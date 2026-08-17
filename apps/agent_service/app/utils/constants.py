"""Constants for websocket communication and agent text mode."""

# WebSocket Message Types (server -> client)
class WsMessageType:
    MESSAGE = "message"
    STATE_UPDATE = "state_update"
    ERROR = "error"
    STREAM = "stream"
