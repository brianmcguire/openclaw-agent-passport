import { dispatchGatewayMethod } from "openclaw/plugin-sdk/gateway-method-runtime";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { InventoryError, type OccConfig } from "./occ.js";
import { localInventory, registryService } from "./service.js";

export default definePluginEntry({
  id: "agent-passport",
  name: "Agent Passport",
  description: "Review ownership, risk and review dates for Gateway or Enterprise agents.",
  register(api) {
    const registry = registryService({
      directory: api.runtime.state.resolveStateDir(),
      enterprise: api.pluginConfig?.enterprise as OccConfig | undefined,
      async listLocal() {
        const result = await dispatchGatewayMethod("agents.list", {}, { timeoutMs: 8000 }).catch(() => null);
        if (!result?.ok)
          throw new InventoryError("Could not list agents. Check Gateway administrator access and retry.");
        return localInventory(result.payload);
      },
    });
    const admin = { scope: "operator.admin" } as const;
    api.registerGatewayMethod(
      "agent-passport.list",
      ({ signal, hasCurrentClientAuthority }) =>
        registry(() => !signal?.aborted && hasCurrentClientAuthority?.() !== false),
      admin,
    );
    api.registerGatewayMethod(
      "agent-passport.save",
      ({ signal, hasCurrentClientAuthority, params }) =>
        registry(() => !signal?.aborted && hasCurrentClientAuthority?.() !== false, params),
      admin,
    );
  },
});
