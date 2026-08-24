"""Patch for python-genai issue #1807 / ADK issue #3424.

FastMCP generates JSON schemas with `anyOf` for Optional/Union types:
    {"anyOf": [{"type": "string"}, {"type": "null"}], "default": null}

Vertex AI requires a single top-level `type` on every property. The genai
SDK's Schema.from_json_schema() conversion strips `type` when `anyOf` is
present, causing INVALID_ARGUMENT errors.

FIX: Completely flatten anyOf constructs by replacing them with the inferred
concrete type, removing the anyOf/default fields entirely. This produces
schemas that pass cleanly through every conversion layer.

Import this module at the very top of your entrypoint before any other
ADK/genai imports.
"""

import copy
import logging

logger = logging.getLogger(__name__)

logger.debug("[adk_schema_fix] Module loaded — applying patches...")


def _flatten_any_of(schema):
    """Recursively flatten anyOf constructs into concrete types.

    Transforms:
        {"anyOf": [{"type": "string"}, {"type": "null"}], "default": null}
    Into:
        {"type": "string"}

    For complex anyOf like attendees:
        {"anyOf": [{"type": "array", "items": ...}, {"type": "null"}]}
    Into:
        {"type": "array", "items": ...}

    This removes anyOf entirely so Schema.from_json_schema() can't interfere.
    """
    if not isinstance(schema, dict):
        return schema

    # Handle anyOf by flattening to the first non-null member
    if "anyOf" in schema:
        any_of = schema["anyOf"]
        # Find the first non-null type member
        concrete = None
        for member in any_of:
            if isinstance(member, dict) and member.get("type") != "null":
                concrete = member
                break

        if concrete:
            # Preserve description from the parent node
            desc = schema.get("description")
            # Replace the entire node with the concrete member
            schema.clear()
            schema.update(copy.deepcopy(concrete))
            if desc and "description" not in schema:
                schema["description"] = desc
        else:
            # All members are null or unresolvable — fallback to string
            desc = schema.get("description")
            schema.clear()
            schema["type"] = "string"
            if desc:
                schema["description"] = desc

    # Ensure type exists even without anyOf
    if "type" not in schema:
        if "properties" in schema:
            schema["type"] = "object"
        elif "items" in schema:
            schema["type"] = "array"
        elif "enum" in schema:
            schema["type"] = "string"
        elif any(key in schema for key in ("description", "default", "title")):
            schema["type"] = "string"

    # Remove 'default' with null values — Vertex AI rejects them
    if schema.get("default") is None and "default" in schema:
        del schema["default"]

    # Remove additionalProperties — Gemini doesn't support it
    schema.pop("additionalProperties", None)

    # Recurse into object properties
    for prop_name in list(schema.get("properties", {}).keys()):
        prop_val = schema["properties"][prop_name]
        if isinstance(prop_val, dict):
            schema["properties"][prop_name] = _flatten_any_of(prop_val)

    # Recurse into array items
    if isinstance(schema.get("items"), dict):
        schema["items"] = _flatten_any_of(schema["items"])

    # Recurse into remaining oneOf / allOf (shouldn't exist after flatten)
    for key in ("oneOf", "allOf"):
        if key in schema and isinstance(schema[key], list):
            schema[key] = [_flatten_any_of(m) for m in schema[key]]

    return schema


def _apply():
    """Monkey-patch ADK McpTool._get_declaration to flatten schemas."""
    try:
        from google.adk.tools.mcp_tool.mcp_tool import McpTool

        _original_get_declaration = McpTool._get_declaration

        def _patched_get_declaration(self):
            """Flatten anyOf in inputSchema before FunctionDeclaration creation."""
            mcp_tool = getattr(self, "_mcp_tool", None)
            if mcp_tool and hasattr(mcp_tool, "inputSchema"):
                raw = mcp_tool.inputSchema
                if isinstance(raw, dict):
                    flattened = _flatten_any_of(copy.deepcopy(raw))
                    mcp_tool.inputSchema = flattened
                    tool_name = getattr(self, "name", "unknown")
                    props = flattened.get("properties", {})
                    has_any_of = [k for k, v in props.items()
                                  if isinstance(v, dict) and "anyOf" in v]
                    missing_type = [k for k, v in props.items()
                                   if isinstance(v, dict) and "type" not in v]
                    logger.debug(
                        f"[adk_schema_fix] Flattened '{tool_name}': "
                        f"{len(props)} props, "
                        f"remaining anyOf: {has_any_of}, "
                        f"missing type: {missing_type}"
                    )
            return _original_get_declaration(self)

        McpTool._get_declaration = _patched_get_declaration
        logger.info("Applied MCP schema patch: McpTool._get_declaration flattens anyOf")
    except (ImportError, AttributeError) as exc:
        logger.warning(f"MCP schema patch failed: {exc}")


_apply()
