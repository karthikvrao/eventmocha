"""Veo video generation helper for EventMocha Agent Service."""

import asyncio
import logging
from typing import Optional
from google import genai
from google.genai import types
from ..config import settings
from app.utils.constants import (
    VIDEO_DURATION_SECONDS,
    VEO_POLL_INTERVAL_SECONDS,
    VIDEO_ASPECT_RATIO,
    VIDEO_RESOLUTION,
)
from app.services.firestore_service import gs_to_public_url

logger = logging.getLogger(__name__)


async def generate_single_video_clip(
    prompt: str,
    client: genai.Client,
    model_name: str,
    event_id: str,
    session_id: str,
    aspect_ratio: str = VIDEO_ASPECT_RATIO,
    duration_seconds: int = VIDEO_DURATION_SECONDS,
) -> Optional[dict]:
    """Generate a single video teaser clip using Veo via Vertex AI GenAI client.

    Args:
        prompt: Cinematic description of the video to generate.
        client: Authenticated google.genai.Client instance.
        model_name: Vertex AI Veo model name.
        event_id: Target event identifier.
        session_id: Active session identifier.
        aspect_ratio: Video aspect ratio (e.g. "16:9", "9:16", "1:1").
        duration_seconds: Target video length in seconds.

    Returns:
        dict with 'video_uri', 'public_url', and 'pending' status, or None on failure.
    """
    try:
        gen_config_kwargs: dict = {
            "aspect_ratio": aspect_ratio,
            "number_of_videos": 1,
            "resolution": VIDEO_RESOLUTION,
            "person_generation": "allow_adult",
            "enhance_prompt": True,
            "generate_audio": True,
            # The trailing slash means the service will generate a filename
            "output_gcs_uri": f"gs://{settings.gcs_bucket_name}/videos/{event_id}/{session_id}/",
        }

        logger.info(f"Initiating Veo video generation for prompt: {prompt[:60]}... (aspect_ratio={aspect_ratio})")

        # Start video generation operation
        operation = client.models.generate_videos(
            model=model_name,
            prompt=prompt,
            config=types.GenerateVideosConfig(**gen_config_kwargs),
        )

        # Poll until done (with a safety timeout)
        max_polls = 12  # 12 * 5s = 1 minute
        poll_count = 0

        while not operation.done and poll_count < max_polls:
            await asyncio.sleep(VEO_POLL_INTERVAL_SECONDS)
            poll_count += 1
            try:
                operation = client.operations.get(operation)
                logger.info(f"Veo polling {poll_count}/{max_polls}: done={operation.done}")
            except Exception as poll_err:
                logger.warning(f"Veo poll check failed (will retry): {poll_err}")
                continue

        if not operation.done:
            logger.warning(f"Veo generation timed out after {poll_count} polls. Continuing in background.")
            video_uri = f"gs://{settings.gcs_bucket_name}/videos/{event_id}/{session_id}/video_0.mp4"
            public_url = gs_to_public_url(video_uri)
            return {"video_uri": video_uri, "public_url": public_url, "pending": True}

        if operation.error:
            logger.error(f"Veo API returned error: {operation.error}")
            return None

        if not operation.response or not operation.response.generated_videos:
            logger.error("Veo API succeeded but returned no videos.")
            return None

        video_uri = operation.response.generated_videos[0].video.uri
        public_url = gs_to_public_url(video_uri)
        logger.info(f"Veo video generation succeeded: {public_url}")
        return {"video_uri": video_uri, "public_url": public_url, "pending": False}

    except Exception as exc:
        logger.error(f"Failed to generate video clip via Veo: {exc}")
        return None
