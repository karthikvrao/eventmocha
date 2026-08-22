"""ContentPipeline — SequentialAgent wrapping CGM + ResponseFormatter.

Replaces ContentGenerationManager as the direct sub-agent of Orchestrator.
Execution order (sequential, guaranteed):
  1. ContentGenerationManager — does research, calls content tools, executes
     MCP workspace actions, writes assembled result to output_key="agent_response".
  2. ResponseFormatter — reads {agent_response?} from state and emits a
     strictly typed FinalResponse JSON (output_key="structured_agent_response").

The two-step design cleanly separates:
  - "Doing work" (CGM with tools + MCP) from
  - "Formatting output" (ResponseFormatter with output_schema, no tools).
This sidesteps the ADK limitation where output_schema disables reliable tool use.
"""

from google.adk.agents import SequentialAgent

from .content_generation_manager import content_generation_manager
from .response_formatter import response_formatter


content_pipeline = SequentialAgent(
    name="ContentPipeline",
    description=(
        "Runs the full content creation pipeline: "
        "ContentGenerationManager (research → generate → workspace actions) "
        "followed by ResponseFormatter (structured JSON output enforcement)."
    ),
    sub_agents=[content_generation_manager, response_formatter],
)
