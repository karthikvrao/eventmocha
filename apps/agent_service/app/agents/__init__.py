"""agents package – exports the root agent for ADK.

Only the orchestrator is exposed publicly. All sub-agents and tools
are imported transitively through the agent tree.
"""

from .orchestrator import text_orchestrator, voice_orchestrator

orchestrator = text_orchestrator

__all__ = ["text_orchestrator", "voice_orchestrator", "orchestrator"]
