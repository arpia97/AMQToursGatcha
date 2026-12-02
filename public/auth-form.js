export function authFormHTML(mode = "login") {
  const recovery = mode === "recover",
    register = mode !== "login";
  const title = recovery
    ? "Recover Your Account."
    : register
      ? "Join AMQ Gatcha."
      : "Good to See You Again.";
  const description = recovery
    ? "Use the one-use recovery code from your host to set a new password."
    : register
      ? "Choose a username and password. You can play immediately. A host must verify your account before you use auctions, player listings or trades."
      : "Sign in with your username, AMQ Tours ID or alias.";
  const signup = register && !recovery;
  const codeLabel = recovery ? "Account recovery code" : "Host-issued one-use code (optional for new usernames)";
  const codeField = register ? `<label>${codeLabel}<input name="code" ${recovery ? "required " : ""}autocomplete="off"></label>` : "";
  const warning = signup ? '<input type="hidden" name="signupType" value="self"><strong class="host-warning">Creating alternate accounts is strictly forbidden.</strong>' : "";
  return `<h2>${title}</h2><p>${description}</p><div class="tabs"><button class="tab ${register ? "" : "active"}" data-action="signin-form">Sign in</button><button class="tab ${register && !recovery ? "active" : ""}" data-action="register-form">Register</button></div><form id="auth-form" class="stack"><input type="hidden" name="mode" value="${register ? "register" : "login"}">${warning}<label>${signup ? "Choose a username, or enter your Tours ID with a host code" : "Username or AMQ player ID / alias"}<input name="player" required autocomplete="username" maxlength="100"></label>${codeField}<label>Password<input type="password" name="password" required minlength="${register ? 12 : 8}" maxlength="256" autocomplete="${register ? "new-password" : "current-password"}"></label><div class="form-error" role="alert"></div><button type="submit" class="button full">${recovery ? "Set new password" : register ? "Create account" : "Sign in"} →</button><span class="form-hint">${register ? "Use at least 12 characters." : "Need a password reset? Ask your tour host for a recovery code."}</span></form>${!recovery ? '<button type="button" class="text-button" data-action="recovery-form">Recover account access →</button>' : ""}`;
}
