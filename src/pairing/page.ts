export const linkingPage = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Eight Sleep for Google Home</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b0c0d;color:#fafafa;font:16px/1.5 system-ui,sans-serif;display:grid;min-height:95svh;place-items:center}
main{width:min(436px,100%);padding:32px}
h1{font-size:32px;font-weight:550;letter-spacing:-1px;line-height:1.12;margin:12px 0}
p{color:#c9cacc}small{color:#9ba4b0}label{display:block;font-weight:500;margin:28px 0 6px}
button,input{display:block;width:100%;padding:14px;border-radius:10px;font:inherit}
input{background:#161719;color:white;border:1px solid #515254}button{border:none;margin:12px 0 16px;background:#eef3ff;color:#14191f;font-weight:600}
</style></head><body><main>
<small>Independent household integration</small><h1>Eight Sleep for Google Home</h1>
<p>${process.env.EIGHT_MODE === "live" ? "Allow Google Home to control your connected bed sides. Household members with access can issue commands." : "Simulation only. This test does not change your bed."}</p>
<form method="post"><label for="key">One-time pairing code</label>
<small id="hint">Use the code from your bridge setup. No email is sent. The person who set up the bridge can run <code>deploy/pair</code> to get a fresh code.</small>
<input required type="password" name="key" id="key" aria-describedby="hint" autocomplete="one-time-code" autocapitalize="none" autocorrect="off" spellcheck="false">
<button>Link Google Home</button></form>
<small>Only continue if you started setup in Google Home. This independent connector is not operated by Eight Sleep or Google.</small>
</main></body></html>`;

export function pairingScreen(
  email: boolean,
  status?: "sent" | "limited" | "unavailable" | "invalid",
) {
  const feedback = {
    sent: "Check the household inbox for your eight-digit code. It expires in 10 minutes.",
    limited:
      "Please wait before requesting another code. Up to four requests are allowed per hour.",
    unavailable:
      "Email could not be sent. Try again later or use the code from deploy/pair.",
    invalid: "Code invalid or expired. Check the code or request a new one.",
  };
  let page = linkingPage;
  if (email)
    page = page
      .replace(
        /<small id="hint">.*?<\/small>/,
        '<small id="hint">Send a code to the email address configured for this household, or use the code from deploy/pair.</small>',
      )
      .replace(
        '<form method="post">',
        '<form method="post"><button name="send" value="email">Email me a code</button></form><form method="post">',
      );
  if (status && feedback[status])
    page = page.replace(
      '<form method="post">',
      '<p role="alert">' + feedback[status] + '</p><form method="post">',
    );
  return page;
}
