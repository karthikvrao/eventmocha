"""Revision tool for staging media assets for revision during natural language critiques."""

import logging
from typing import Optional, List, Dict, Any
from google.adk.tools import ToolContext, FunctionTool

logger = logging.getLogger(__name__)


def stage_revision_targets(
    target_assets: str,
    user_critique: str,
    tool_context: ToolContext,
) -> dict:
    """Stage existing media assets for revision based on natural language critique.

    Call this tool when the user provides natural language feedback or revision requests
    (e.g., 'make the poster darker and the video teaser faster') without selecting cards in the UI.
    This writes the matching assets to `revision_targets` and sets `user_critique` in session state.

    Args:
        target_assets: Comma-separated categories, platform names, asset titles, or asset IDs to revise
                       (e.g., 'poster', 'video', 'instagram', 'whatsapp', 'email', 'asset_poster_123', or 'all').
        user_critique: The user's feedback or revision instructions.
        tool_context: ADK ToolContext providing access to session state.

    Returns:
        A dict with the status of staging and the list of staged asset summaries.
    """
    state = tool_context.state or {}
    registry = state.get("generated_assets", {})
    if not isinstance(registry, dict) or not registry:
        return {
            "status": "not_found",
            "message": "No generated assets found in session history to revise."
        }

    category_aliases = {
        "banner": "poster",
        "graphic": "poster",
        "image": "poster",
        "social": "social_post",
        "post": "social_post",
        "teaser": "video",
        "clip": "video",
        "invite": "email",
        "invitation": "email",
    }

    raw_tokens = [token.strip().lower() for token in (target_assets or "").split(",") if token.strip()]
    if not raw_tokens:
        return {
            "status": "error",
            "message": "No target_assets provided. Specify target categories, titles, or asset IDs (e.g. 'poster', 'video', 'all')."
        }

    matched_targets: List[Dict[str, Any]] = []
    matched_root_ids = set()

    for token in raw_tokens:
        if token in ("all", "*", "everything"):
            for root_id, asset_entry in registry.items():
                if root_id not in matched_root_ids:
                    matched_targets.append(asset_entry)
                    matched_root_ids.add(root_id)
            break

        norm_token = category_aliases.get(token, token)

        # Search across all active assets in registry
        for root_id, asset_entry in registry.items():
            if root_id in matched_root_ids:
                continue

            cat = (asset_entry.get("content_category") or "").lower()
            title = (asset_entry.get("title") or "").lower()
            asset_type = (asset_entry.get("asset_type") or "").lower()
            active_id = str(asset_entry.get("active_asset_id") or "").lower()

            # Exact or substring match against title, category, asset_type, alias, or ID
            if (
                token in title
                or norm_token in title
                or norm_token == cat
                or norm_token == asset_type
                or token == cat
                or token == root_id.lower()
                or token == active_id
            ):
                matched_targets.append(asset_entry)
                matched_root_ids.add(root_id)

    if matched_targets:
        state["revision_targets"] = matched_targets
        state["user_critique"] = user_critique
        logger.info(
            f"[stage_revision_targets] Staged {len(matched_targets)} asset(s) for revision: "
            f"{[t.get('title') or t.get('content_category') for t in matched_targets]} with critique: {user_critique[:80]!r}"
        )
        return {
            "status": "staged",
            "staged_assets": [
                {
                    "root_asset_id": t.get("root_asset_id"),
                    "title": t.get("title"),
                    "content_category": t.get("content_category"),
                    "asset_type": t.get("asset_type"),
                    "version": t.get("version"),
                }
                for t in matched_targets
            ],
            "count": len(matched_targets),
            "message": f"Successfully staged {len(matched_targets)} asset(s) for revision."
        }

    return {
        "status": "not_found",
        "message": f"No generated assets found matching '{target_assets}'."
    }


stage_revision_tool = FunctionTool(stage_revision_targets)
