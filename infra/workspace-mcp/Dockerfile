# Use the official uv base image with Python 3.12
FROM astral/uv:python3.12-bookworm-slim

# Set the working directory
WORKDIR /app

# Enable bytecode compilation for faster startups
ENV UV_COMPILE_BYTECODE=1

# Install workspace-mcp (--no-cache keeps image size small)
RUN uv pip install --system --no-cache 'workspace-mcp==1.25.0'

# Cloud Run injects the PORT environment variable (default 8080)
ENV PORT=8080
ENV WORKSPACE_MCP_PORT=8080
EXPOSE 8080

# ---------------------------------------------------------------------------
# OAuth 2.1 + External Provider + Stateless mode
#
# MCP_ENABLE_OAUTH21      — required base flag; enables bearer token auth and
#                           the OAuth 2.1 protocol layer in FastMCP.
#
# EXTERNAL_OAUTH21_PROVIDER — tells the server that an external system (EventMocha)
#                           owns the OAuth flow. The server validates incoming
#                           ya29.* Google access tokens via the userinfo API
#                           instead of running its own OAuth consent screen.
#                           All MCP requests (including initialize & tools/list)
#                           MUST carry a valid Authorization: Bearer <token>.
#
# WORKSPACE_MCP_STATELESS_MODE — no credential files on disk; all tokens are
#                           held in-memory. Required for Cloud Run where the
#                           filesystem is ephemeral and read-only.
# ---------------------------------------------------------------------------
ENV MCP_ENABLE_OAUTH21=true
ENV EXTERNAL_OAUTH21_PROVIDER=true
ENV WORKSPACE_MCP_STATELESS_MODE=true
ENV WORKSPACE_MCP_PERMISSIONS="gmail:drafts calendar:full tasks:manage"

# Use ENTRYPOINT for the binary, CMD for default args
ENTRYPOINT ["workspace-mcp"]
CMD ["--transport", "streamable-http"]
