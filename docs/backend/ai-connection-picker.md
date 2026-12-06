# AI connection picker (development)

Open Preferences → AI connections. The picker starts setup in one tap. It never silently grants OAuth authorization or pretends a provider is connected. The approved grants list remains authoritative.

- Claude, ChatGPT and Gemini Spark: copy the configured environment's public MCP endpoint and open the provider's setup page. Paste the address into the custom MCP connector form, then complete OAuth. Eligibility and client capabilities vary.
- VS Code and Cursor: produce prefilled desktop install links, with only the public HTTPS MCP endpoint. The user reviews and approves installation and OAuth. Mobile users may need to finish on a computer.
- Other MCP assistant: copy the address only. Use a client that supports authenticated remote MCP.
- If clipboard or browser opening fails, use manual server details. Returning to the app refreshes OAuth grants on native AppState activation.
- The bot receives the app_help handbook after the MCP 1.2.0 function is deployed. An older server may not have the new actions.
- The picker derives its URL from the active app environment, not a hardcoded production project. Never put access tokens, Supabase passwords or service-role keys into an install link.

Provider references checked during implementation:
https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
https://support.google.com/gemini/answer/17209137
https://code.visualstudio.com/api/extension-guides/ai/mcp
https://cursor.com/install-mcp

Test: node scripts/test-ai-connect.cjs. This validates link construction only. Before release, test Android clipboard and external browser behavior, provider sign-in/consent, return navigation, revocation, real grants and a permitted read/write action on an isolated development environment. Provider eligibility, device behavior and final OAuth completion have not been verified by the unit test.
