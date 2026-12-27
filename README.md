# DleCharts MCP

[![Listed on MCPMails](https://mcpmails.com/directory/badge/dlecharts.svg)](https://mcpmails.com/directory/dlecharts)

A read-only remote MCP server for [DleCharts](https://dlecharts.com), a directory and weekly chart of daily browser games (Wordle-style puzzles, trivia, geography, logic and more). Ask your AI assistant what to play today, look up a game, or get the link to build a shareable "My chart".

![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-2ea44f) ![License](https://img.shields.io/badge/license-MIT-blue) ![Auth](https://img.shields.io/badge/auth-none-lightgrey)

**Remote URL:** `https://mcp.dlecharts.com/mcp` (Streamable HTTP, no API key)

中文简介：DleCharts 是每日猜词、每日问答类小游戏的榜单与目录站。这个 MCP 让 AI 助手可以查询游戏列表、玩法简介、本周榜单位置，并返回 dlecharts.com 上对应的页面链接。只读，无需密钥，限流约每 IP 每分钟 60 次。

## Connect

Claude Code:

```bash
claude mcp add --transport http dlecharts https://mcp.dlecharts.com/mcp
```

Claude Desktop (`claude_desktop_config.json`), Windsurf (`mcp_config.json`), or any client that only supports stdio, through `mcp-remote`:

```json
{
  "mcpServers": {
    "dlecharts": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://mcp.dlecharts.com/mcp"]
    }
  }
}
```

Cursor (`~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "dlecharts": { "url": "https://mcp.dlecharts.com/mcp" }
  }
}
```

VS Code (`.vscode/mcp.json`):

```json
{
  "servers": {
    "dlecharts": { "type": "http", "url": "https://mcp.dlecharts.com/mcp" }
  }
}
```

## Tools

| Tool | Arguments | What it returns |
| --- | --- | --- |
| `list_games` | `category?`, `limit?`, `offset?` | Categories with counts, or the games in one category, best chart position first. |
| `get_game` | `slug` | Summary, play time, free/account facts, chart history (this week, peak, weeks on chart), official site and DleCharts page. |
| `search_games` | `query`, `category?`, `limit?` | Best matches by name, maker or description. |
| `today_games` | `limit?`, `category?` | The latest weekly chart (top 40), the "what to play now" list. |
| `chart_link` | `games?` (slugs) | Link to [My chart](https://dlecharts.com/my-chart) plus a checklist of the games' pages. The chart is built in the browser on that page. |

Every result carries `page_url` links back to dlecharts.com, and the full data comes from the public site.

## Example questions

- "What are the top 5 daily games this week on DleCharts?"
- "Find daily trivia games where rare answers score more."
- "Tell me about Krillion: how long does it take and is it free?"
- "List the daily geography games."
- "Give me the link to make my own daily games chart to share with friends."

Quick test:

```bash
curl -s https://mcp.dlecharts.com/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"today_games","arguments":{"limit":3}}}'
```

## Notes

- Stateless Streamable HTTP, JSON responses. `GET` returns 405.
- Rate limit: about 60 requests per minute per IP (`429` when exceeded).
- Read-only. No user data is collected or stored.
- Game names belong to their makers. DleCharts links to each game's official site and never lists daily answers.

## Run it yourself

```bash
node server.mjs          # PORT=18090 HOST=127.0.0.1 by default, no dependencies, Node 18+
```

`data/dlecharts.json` is generated from the public DleCharts content by `scripts/build-data.mjs`. Example `systemd` and `nginx` files are in `deploy/`.

More about the site: [dlecharts.com](https://dlecharts.com), [weekly chart](https://dlecharts.com/chart), [how we rank](https://dlecharts.com/how-we-rank).

## License

MIT
