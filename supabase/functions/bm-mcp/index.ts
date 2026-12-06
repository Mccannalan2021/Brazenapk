import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createTools, prepareCreation, isCreateTool, type RelationshipContext } from "./create-actions.ts";
import { buildHelp, helpTool, instructions } from "./ai-guide.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
const ISSUER = `${SUPABASE_URL}/auth/v1`;
const RESOURCE = `${SUPABASE_URL}/functions/v1/bm-mcp`;
const META = `${RESOURCE}/.well-known/oauth-protected-resource`;

const READS: Record<string, string[]> = {
  bm_dashboard: [], bm_balances: [], bm_points_balance: [], bm_relationship_context: [],
  bm_task_list: ["scope","filter"], bm_threads: ["filter","before","max_rows"],
  bm_thread: ["thread_kind","thread_id"], bm_rewards_status: [], bm_pet_status: [],
  bm_pregnancy_status: ["relationship_id"], bm_cycle_status: ["subject"],
  bm_contraception_status: ["relationship_id"], bm_library: ["section","search","category","max_intensity","for_whom","show","offset_rows","max_rows"],
  bm_library_entry: ["entry_id"], bm_library_sections: [], bm_positions_library: [],
  bm_position_detail: ["pos_id"], bm_baby_names_board: [],
  bm_baby_names_discover: ["gender_filter","search_text","origin_filter","country_filter","page_size","page_offset"],
  bm_journal_menu: [], bm_notices_pending: [], bm_needs_approval: [],
  bm_engine_status: [], bm_flow_status: [], bm_ai_memory_get: ["persona"], bm_push_status: []
};

const WRITES: Record<string, string[]> = {
  bm_check_in_save: ["mood","wants","feedback","happiness","horniness","photo","answers"],
  bm_diary_save: ["day","fields","cycle"],
  bm_task_submit: ["occurrence_id"], bm_task_review: ["occurrence_id","approve","feedback"],
  bm_thread_reply: ["thread_kind","thread_id","body","reply_id"], bm_thread_seen: ["thread_kind","thread_id"],
  bm_reward_claim: ["reward_id","request_id"], bm_reward_request: ["reward_id","request_id","note"],
  bm_reward_complete: ["claim_id","feedback"], bm_reward_decide: ["claim_id","approve","note"],
  bm_reward_propose: ["request_id","title","cost","description","note","currency"],
  bm_reward_proposal_respond: ["proposal_id","accept"],
  bm_petition_ask: ["kind","target","note","requested_due"], bm_petition_decide: ["petition_id","verdict","note"],
  bm_journal_save_entry: ["entry_id","title","body","location","people","words","acts","positions"],
  bm_journal_save_note: ["note_id","body"], bm_journal_add_comment: ["target_type","target_id","body"],
  bm_journal_add_option: ["category","label"], bm_journal_review_recap: ["recap_id","approve","rating","feedback","expected_revision"],
  bm_journal_save_recap: ["recap_id","happened_on","title","story","rating","duration_minutes","location","people","words","acts","positions","toys","extras"],
  
  
  bm_position_save_custom: ["pos_id","name","category","intensity","summary","safety","gear"],
  bm_position_save_note: ["note_id","pos_id","note_text","private_note"], bm_position_set_status: ["pos_id","new_status","rating","tried_on"],
  bm_baby_name_add: ["name","gender"], bm_baby_name_vote: ["name_id","vote"],
  bm_baby_name_note_save: ["note_id","name_id","body","private_note"], 
  bm_baby_name_duel_start: ["p_source_type","p_gender","p_candidate_ids"],
  
  bm_cycle_log: ["day","changes","source"], bm_contraception_log: ["method_id","day","status","note"],
  bm_contraception_method_save: ["method_id","method","status","pill_time","next_due","interval_days","notes"],
  bm_propose_contraception: ["relationship_id","methods","note"],
  bm_review_contraception: ["relationship_id","proposal_id","revision","approved","feedback"],
  bm_pregnancy_start: ["test_id","last_period","due_date"], 
  bm_pregnancy_item_save: ["item_id","pregnancy_id","kind","week","label","body","at","provider","done"],
  bm_pregnancy_test_log: ["day","result","photo"], bm_set_pregnancy_choice: ["relationship_id","selected"],
  bm_pet_save: ["name","kind","look"], bm_pet_settings_save: ["changes"],
  bm_focus_set: ["body"], bm_focus_end: ["done"], bm_trying_set: ["active"],
  bm_initiate: ["item_type","item_id"], bm_initiate_answer: ["initiation_id","answer"],
  bm_live_start: ["controller","title"], bm_live_join: ["session_id"],
  bm_live_send: ["session_id","kind","code","label","level","button_id"],
  bm_live_send_photo: ["session_id","photo_path","caption"], 
  bm_live_request_control_switch: ["session_id"],
  bm_live_answer_control: ["session_id","accept"], bm_live_save_button: ["button_id","side","label","emoji","sort_order"],
  bm_today_order_set: ["item_ids"], 
  bm_mark_notification_read: ["notification_id"], bm_notice_ack: ["notice_id"],
  bm_stranger_chat_ack: [], bm_stranger_chat_warning: [], bm_stranger_send: ["message","stranger_name"],
  bm_ai_memory_save: ["persona","notes","new_chat"], bm_ai_memory_forget: ["persona"],
  
};

// Keep the live action registry and the built-in handbook in sync.
const tools = [
  helpTool,
  ...createTools,
  { name: "app_read", description: "Read BrazenMalice app data using an approved read-only app RPC. Call app_help with an operation name for its purpose and accepted inputs. All queries run as the authenticated user and remain subject to the app's authorization checks and RLS.", inputSchema: { type: "object", properties: { operation: { type: "string", enum: Object.keys(READS) }, params: { type: "object", additionalProperties: true } }, required: ["operation"] } },
  { name: "app_write", description: "Create or update BrazenMalice app records using an approved app action. Prefer a dedicated app_create_* tool when creating a new task, reward, reminder, shared note or album. Call app_help for explanations and accepted inputs. The signed-in user's identity and existing database authorization checks are preserved. Destructive/admin/ledger-balance operations are deliberately not exposed.", inputSchema: { type: "object", properties: { operation: { type: "string", enum: Object.keys(WRITES) }, params: { type: "object", additionalProperties: true } }, required: ["operation"] } }
];

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-session-id, mcp-protocol-version, last-event-id",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Expose-Headers": "WWW-Authenticate, MCP-Session-Id"
};

function json(data: unknown, status = 200, extra: Record<string,string> = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json", ...extra } });
}
function rpcResponse(id: unknown, result: unknown) {
  return json({ jsonrpc: "2.0", id, result });
}
function rpcError(id: unknown, code: number, message: string) {
  return json({ jsonrpc: "2.0", id, error: { code, message } });
}
function mcpText(value: unknown) {
  return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value, isError: false };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const url = new URL(req.url);

  if (url.pathname.endsWith("/.well-known/oauth-protected-resource")) {
    return json({
      resource: RESOURCE,
      authorization_servers: [ISSUER],
      bearer_methods_supported: ["header"],
      scopes_supported: ["openid","profile","email","offline_access"]
    });
  }

  if (req.method !== "POST") return json({ error: "Use POST for MCP JSON-RPC requests." }, 405, { "Allow": "POST, OPTIONS" });

  const auth = req.headers.get("Authorization") ?? "";
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match || !ANON_KEY) {
    return json({ error: "A valid Supabase OAuth access token is required." }, 401, {
      "WWW-Authenticate": `Bearer resource_metadata="${META}"`
    });
  }

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${match[1]}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  const { data: userData, error: authError } = await client.auth.getUser(match[1]);
  if (authError || !userData?.user) {
    return json({ error: "The access token is invalid, expired, or revoked." }, 401, {
      "WWW-Authenticate": `Bearer resource_metadata="${META}"`
    });
  }

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body." }, 400); }
  const id = body?.id ?? null;
  if (body?.jsonrpc !== "2.0" || typeof body?.method !== "string") return rpcError(id, -32600, "Invalid JSON-RPC request.");

  if (body.method === "notifications/initialized" || body.method === "notifications/cancelled") {
    return new Response(null, { status: 202, headers: cors });
  }
  if (body.method === "ping") return rpcResponse(id, {});
  if (body.method === "initialize") {
    const requested = body.params?.protocolVersion;
    const supported = ["2025-06-18","2025-03-26","2024-11-05"];
    return rpcResponse(id, {
      protocolVersion: supported.includes(requested) ? requested : "2025-03-26",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "brazenmalice-mcp", version: "1.2.0" },
      instructions
    });
  }
  if (body.method === "tools/list") return rpcResponse(id, { tools });
  if (body.method !== "tools/call") return rpcError(id, -32601, "Method not found.");

  const name = body.params?.name;
  const args = body.params?.arguments ?? {};
  if (!args || typeof args !== "object" || Array.isArray(args)) return rpcError(id, -32602, "Tool arguments must be an object.");
  if (name === "app_help") {
    if (Object.keys(args).some(k => k !== "action") || (args.action !== undefined && (typeof args.action !== "string" || !args.action.trim() || args.action.length > 100))) {
      return rpcError(id, -32602, "app_help accepts only an optional action name.");
    }
    return rpcResponse(id, mcpText(buildHelp(READS, WRITES, createTools, args.action)));
  }
  if (isCreateTool(name)) {
    // Resolve membership on the server, never from arguments supplied by a model.
    const context = await client.rpc("bm_relationship_context");
    if (context.error) return rpcResponse(id, { content: [{ type: "text", text: context.error.message }], isError: true });
    try {
      const plan = prepareCreation(name, args, context.data as RelationshipContext | null, userData.user.id);
      const result = plan.kind === "insert"
        ? await client.from(plan.table).insert(plan.values).select("id").single()
        : await client.rpc("bm_album_save", plan.values);
      if (result.error) {
        const message = result.error.code === "23505"
          ? "This creation ID already exists or the record conflicts with an existing item. Check the app before retrying; do not generate a new ID automatically."
          : result.error.message;
        return rpcResponse(id, { content: [{ type: "text", text: message }], isError: true });
      }
      return rpcResponse(id, mcpText({ created: true, item: name, id: result.data?.id ?? null }));
    } catch (e) {
      return rpcResponse(id, { content: [{ type: "text", text: e instanceof Error ? e.message : "Creation failed." }], isError: true });
    }
  }
  let allowed: string[] | undefined;
  if (typeof args.operation !== "string") return rpcError(id, -32602, "operation must be a string.");
  if (name === "app_read" && Object.prototype.hasOwnProperty.call(READS, args.operation)) allowed = READS[args.operation];
  else if (name === "app_write" && Object.prototype.hasOwnProperty.call(WRITES, args.operation)) allowed = WRITES[args.operation];
  else return rpcError(id, -32602, "Unknown tool.");
  if (!allowed) return rpcError(id, -32602, "That app operation is not enabled.");
  const params = args.params ?? {};
  if (!params || typeof params !== "object" || Array.isArray(params)) return rpcError(id, -32602, "params must be an object.");
  const extraKeys = Object.keys(params).filter(k => !allowed!.includes(k));
  if (extraKeys.length) return rpcError(id, -32602, `Unsupported parameter(s): ${extraKeys.join(", ")}`);

  const { data, error } = await client.rpc(args.operation, params);
  if (error) {
    return rpcResponse(id, { content: [{ type: "text", text: error.message }], isError: true });
  }
  return rpcResponse(id, mcpText(data));
});
