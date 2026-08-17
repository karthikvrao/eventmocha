import json
import os
from datetime import datetime
from typing import Any, Dict, List, Optional
import logging

logger = logging.getLogger(__name__)

# Local persistence directory for development
STORAGE_DIRECTORY = os.path.join(os.path.dirname(__file__), "..", "..", ".local_storage")
STORAGE_FILE_PATH = os.path.join(STORAGE_DIRECTORY, "events.json")


def _ensure_storage_exists() -> None:
    """Create local storage directory and JSON file if not already present."""
    os.makedirs(STORAGE_DIRECTORY, exist_ok=True)
    if not os.path.exists(STORAGE_FILE_PATH):
        with open(STORAGE_FILE_PATH, "w", encoding="utf-8") as file_handle:
            json.dump([], file_handle)


def _load_events() -> List[Dict[str, Any]]:
    """Read all event records from the local file storage."""
    _ensure_storage_exists()
    try:
        with open(STORAGE_FILE_PATH, "r", encoding="utf-8") as file_handle:
            return json.load(file_handle)
    except Exception as error_message:
        logger.error(f"Failed to read events from local file: {error_message}")
        return []


def _save_events(events_list: List[Dict[str, Any]]) -> None:
    """Write all event records to the local file storage."""
    _ensure_storage_exists()
    try:
        with open(STORAGE_FILE_PATH, "w", encoding="utf-8") as file_handle:
            json.dump(events_list, file_handle, indent=2, default=str)
    except Exception as error_message:
        logger.error(f"Failed to save events to local file: {error_message}")


async def list_events_for_user(
    user_id: str,
    offset: int = 0,
    limit: int = 20
) -> List[Dict[str, Any]]:
    """Retrieve paginated events belonging to a specific user."""
    all_events = _load_events()
    user_events = [
        event_item for event_item in all_events
        if event_item.get("created_by") == user_id or event_item.get("created_by") == "dev-user"
    ]
    # Sort by updated_at descending
    user_events.sort(
        key=lambda item: item.get("updated_at") or item.get("created_at") or "",
        reverse=True
    )
    return user_events[offset:offset + limit]


async def count_events_for_user(user_id: str) -> int:
    """Count total events belonging to a specific user."""
    all_events = _load_events()
    user_events = [
        event_item for event_item in all_events
        if event_item.get("created_by") == user_id or event_item.get("created_by") == "dev-user"
    ]
    return len(user_events)


async def get_event_by_id(event_id: str) -> Optional[Dict[str, Any]]:
    """Fetch an event record by its unique identifier."""
    all_events = _load_events()
    for event_item in all_events:
        if event_item.get("id") == event_id:
            return event_item
    return None


async def save_event(event_dict: Dict[str, Any]) -> Dict[str, Any]:
    """Create or replace an event record in local storage."""
    all_events = _load_events()
    existing_index = None
    for index_counter, item in enumerate(all_events):
        if item.get("id") == event_dict.get("id"):
            existing_index = index_counter
            break

    if existing_index is not None:
        all_events[existing_index] = event_dict
    else:
        all_events.append(event_dict)

    _save_events(all_events)
    return event_dict


async def delete_event_by_id(event_id: str) -> bool:
    """Remove an event record from local storage by ID."""
    all_events = _load_events()
    filtered_events = [item for item in all_events if item.get("id") != event_id]
    if len(filtered_events) != len(all_events):
        _save_events(filtered_events)
        return True
    return False
