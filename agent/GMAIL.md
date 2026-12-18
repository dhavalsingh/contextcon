# Connect Gmail

Gmail starts disabled. The [Workspace MCP server](https://github.com/taylorwilsdon/google_workspace_mcp) can search and read messages. Pi can send results to the configured model, so use a demo inbox for the hackathon.

1. In a personal Google Cloud project, [enable the Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com). Configure [Google Auth Platform](https://console.cloud.google.com/auth/overview) if prompted. For an external app in testing, add your Google account under Audience → Test users.
2. [Create a Desktop app OAuth client](https://console.cloud.google.com/auth/clients/create) and download its JSON. Replace the example filename below with your download's name. Keep this file and the tokens out of the project and chat.

   ```sh
   mkdir -p -m 700 ~/.config/contextcon/gmail
   install -m 600 ~/Downloads/client_secret_EXAMPLE.json ~/.config/contextcon/gmail/client_secret.json
   ```

3. Run `./agent/pi` from the repo root, open `/mcp`, and enable Gmail. Ask Pi to “Use search_gmail_messages for me@example.com with the query subject:ContextConDemo. Return only the number of matches.” Substitute your email address.
4. Leave Pi running while you approve access in your browser. Open the authorization link from the tool if the browser stays closed. Check that Gmail access is read-only. Repeat the prompt once Google confirms access.

Disable Gmail in `/mcp` to stop using it. To revoke the grant, remove the app under [Google Account connections](https://myaccount.google.com/connections). Your OAuth client and tokens live in `~/.config/contextcon/gmail/`.
