"""Custom Gemini model subclass for live voice/audio mode.

Resolves the ADK seeding issue where the Gemini Live API session hangs if the
conversation history ends with a model message (ADK sets turn_complete=False,
which locks the Live API server waiting for more client content stream frames,
blocking Voice Activity Detection and ignoring realtime audio chunks).
"""

import asyncio
import contextlib
import logging
from functools import cached_property
from typing import AsyncGenerator
from google.adk.models.google_llm import Gemini
from google.adk.models.gemini_llm_connection import GeminiLlmConnection
from google.adk.utils.content_utils import filter_audio_parts
from google.genai import types
from google.adk.models.llm_response import LlmResponse

logger = logging.getLogger(__name__)


class VoiceCompatibleGeminiLlmConnection(GeminiLlmConnection):
    """Voice-compatible Gemini LLM connection.

    Overrides `send_history` to always set `turn_complete=True` when seeding history,
    signaling to the Live API server that history seeding is complete so it can
    correctly enter the idle listening state and activate Voice Activity Detection.
    Also handles clean close propagation by converting ConnectionClosed to CancelledError.
    """

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.intentional_close = False

    async def close(self) -> None:
        """Closes the connection, marking it as intentionally closed."""
        self.intentional_close = True
        await super().close()

    async def receive(self) -> AsyncGenerator[LlmResponse, None]:
        """Receives model responses, raising CancelledError if connection was closed intentionally."""
        try:
            async for response in super().receive():
                yield response
        except (Exception, asyncio.CancelledError) as receive_error:
            if getattr(self, "intentional_close", False):
                logger.info("Connection closed intentionally, raising CancelledError: %s", receive_error)
                raise asyncio.CancelledError() from receive_error
            raise

    async def send_history(self, history: list[types.Content]) -> None:
        """Sends conversation history to the Gemini model and closes the turn.

        Args:
            history: List of past conversation turns to seed.
        """
        # Filter out audio parts from history (already transcribed/not supported by Live API)
        filtered_contents = [
            filtered_item
            for content_item in history
            if (filtered_item := filter_audio_parts(content_item)) is not None
        ]

        if filtered_contents:
            logger.debug("Sending history to live connection: %s", filtered_contents)
            # Fix: Always send turn_complete=True.
            # History is always complete; if the last turn is from 'model', the model
            # has nothing to generate and will stay idle but ready to listen (VAD active).
            # If the last turn is from 'user', the model will generate the response immediately.
            await self._gemini_session.send_client_content(
                turns=filtered_contents,
                turn_complete=True,
            )
        else:
            logger.info("No content is sent to live connection")


class VoiceCompatibleGemini(Gemini):
    """Custom Gemini model subclass that uses VoiceCompatibleGeminiLlmConnection.

    Also overrides `api_client` and `_live_api_client` to use the
    `google_cloud_voice_model_location` from config. This allows the main
    GOOGLE_CLOUD_LOCATION to be set to 'global' (for gemini-3.x image models)
    while the Live API voice model runs in a specific region (e.g. europe-west8).

    Follows the ADK-documented pattern for per-model location override:
    https://google.github.io/adk-docs — see Gemini class docstring.
    """

    @cached_property
    def api_client(self):
        """Override to use google_cloud_voice_model_location instead of default GOOGLE_CLOUD_LOCATION."""
        from google.genai import Client
        from ..config import settings

        # Only override location if gc_audio_model_location differs from the default
        # GOOGLE_CLOUD_LOCATION. If they're the same, fall through to parent behavior.
        if settings.google_cloud_voice_model_location != settings.google_cloud_location:
            logger.info(
                f"VoiceCompatibleGemini: Using location={settings.google_cloud_voice_model_location} "
                f"(overriding default {settings.google_cloud_location})"
            )
            return Client(vertexai=True, location=settings.google_cloud_voice_model_location)
        return super().api_client

    @cached_property
    def _live_api_client(self):
        """Override to use google_cloud_voice_model_location for Live API connections."""
        from google.genai import Client
        from ..config import settings

        if settings.google_cloud_voice_model_location != settings.google_cloud_location:
            logger.info(
                f"VoiceCompatibleGemini: Live API using location={settings.google_cloud_voice_model_location}"
            )
            return Client(
                vertexai=True,
                location=settings.google_cloud_voice_model_location,
                http_options=types.HttpOptions(
                    headers=self._tracking_headers(),
                    api_version=self._live_api_version,
                ),
            )
        return super()._live_api_client

    @contextlib.asynccontextmanager
    async def connect(self, llm_request) -> VoiceCompatibleGeminiLlmConnection:
        """Connects to the Gemini model and returns a voice-compatible connection."""
        async with super().connect(llm_request) as live_connection:
            voice_conn = VoiceCompatibleGeminiLlmConnection(
                live_connection._gemini_session,
                api_backend=live_connection._api_backend,
                model_version=live_connection._model_version,
            )
            # Replicate any internal state initialized by the parent connection
            voice_conn._input_transcription_text = live_connection._input_transcription_text
            voice_conn._output_transcription_text = live_connection._output_transcription_text
            yield voice_conn
