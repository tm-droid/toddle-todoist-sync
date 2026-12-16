// One place for calls to Todoist and Notion: JSON in, JSON out, a short
// wait and retry when the app says we're going too fast.

function callApi(method, url, token, body, extraHeaders) {
  const headers = Object.assign({ Authorization: 'Bearer ' + token }, extraHeaders || {});
  const opts = { method: method, headers: headers, muteHttpExceptions: true };
  if (body !== undefined) {
    opts.contentType = 'application/json';
    opts.payload = JSON.stringify(body);
  }
  for (let attempt = 0; ; attempt++) {
    const res = UrlFetchApp.fetch(url, opts);
    const code = res.getResponseCode();
    if ((code === 429 || code >= 500) && attempt < 3) {
      Utilities.sleep(1500 * (attempt + 1));
      continue;
    }
    const text = res.getContentText();
    if (code === 404) return { notFound: true };
    if (code === 401 || code === 403) throw new ApiError('That token was turned down. Make a new one and paste it in Set up.', code);
    if (code >= 300) throw new ApiError(method + ' ' + url.replace(/\?.*/, '') + ' failed (' + code + '): ' + text.slice(0, 200), code);
    return text ? JSON.parse(text) : {};
  }
}

class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}
