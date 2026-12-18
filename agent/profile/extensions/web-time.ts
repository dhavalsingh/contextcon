import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { McpClient, StdioTransport } from "@earendil-works/pi-mcp";
import { readFileSync } from "node:fs";
import { Type } from "typebox";

// Pi Web UI 0.122 can list the server but omit its tools from chat.
export default function (pi: ExtensionAPI) {
  if (!process.env.PI_WEB_DATA_DIR) return;
  pi.registerTool({
    name: "world_time",
    label: "Time MCP",
    description: "Get the current time in an IANA timezone, or convert HH:MM from that timezone to another via the time MCP.",
    parameters: Type.Object({
      timezone: Type.String(),
      time: Type.Optional(Type.String()),
      target_timezone: Type.Optional(Type.String())
    }),
    async execute(_id, { timezone, time, target_timezone }, signal) {
      const file = process.env.PI_CODING_AGENT_DIR + "/mcp.json";
      const server = JSON.parse(readFileSync(file, "utf8")).mcpServers?.time;
      if (!server || server.enabled === false) throw new Error("Time MCP disabled");
      if (!!time !== !!target_timezone) throw new Error("Conversion requires both time and target_timezone");
      const client = new McpClient({ name: "contextcon", version: "1.0.0", requestTimeoutMs: 15000 });
      try {
        await client.connect(new StdioTransport({ command: server.command, args: server.args }));
        const result = time
          ? await client.callTool("convert_time", { source_timezone: timezone, time, target_timezone }, { signal })
          : await client.callTool("get_current_time", { timezone }, { signal });
        const text = result.content.filter(c => c.type === "text").map(c => c.text).join("\n");
        if (result.isError || !text) throw new Error(text || "No time returned");
        return { content: [{ type: "text", text }], details: {} };
      } finally {
        await client.close();
      }
    }
  });
}
