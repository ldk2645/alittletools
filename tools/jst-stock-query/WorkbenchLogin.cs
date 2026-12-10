using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;

internal sealed class WorkbenchLogin
{
    private const string SessionFile = @"data\sessions\jushuitan.dpapi";
    private const string AccountFile = @"config\accounts.local.json";
    private const string SessionMagic = "GIFT-SESSION-DPAPI-1\n";
    private const string AccountMagic = "GIFT-ACCOUNT-DPAPI-1\n";
    private const string VerifiedLogin = @"['https://www.erp321.com','https://dopre.jushuitan.com'].includes(location.origin) && location.pathname==='/login.aspx'";
    private const string FindLogin = @"
      const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
      const one = selector => { const matches = [...document.querySelectorAll(selector)].filter(visible); return matches.length === 1 ? matches[0] : null; };
      const user = one('#login_id'), password = one('#password');
      const submit = one('#login-sub') || [...document.querySelectorAll('button')].find(el => visible(el) && el.innerText.trim() === '立即登录');
      const agreement = one('#agreementCheck') || one('input[type=checkbox]');
      const challenge = [...document.querySelectorAll('input,iframe')].some(el => visible(el) && /captcha|geetest|verification|(?:^|[-_])verify(?:$|[-_])|验证码|验证/i.test([el.id,el.name,el.placeholder,el.title,el.src].join(' ')));
      if (!user || user.placeholder !== '邮箱地址/手机号码' || user.disabled ||
          !password || password.type !== 'password' || password.disabled ||
          !submit || submit.innerText.trim() !== '立即登录' || submit.disabled ||
          !agreement || agreement.type !== 'checkbox' || challenge) return false;";

    private readonly string directory;
    private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };

    internal WorkbenchLogin(string directory) { this.directory = directory; }

    internal static bool IsErpAddress(Uri uri)
    {
        return uri.Scheme == Uri.UriSchemeHttps && uri.IsDefaultPort && String.IsNullOrEmpty(uri.UserInfo) && IsErpDomain(uri.Host);
    }

    internal static bool IsLoginAddress(Uri uri)
    {
        return IsErpAddress(uri) && uri.AbsolutePath == "/login.aspx" && (uri.Host == "www.erp321.com" || uri.Host == "dopre.jushuitan.com");
    }

    private static bool IsErpDomain(string value)
    {
        var host = value.TrimStart('.').ToLowerInvariant();
        return host == "jushuitan.com" || host.EndsWith(".jushuitan.com", StringComparison.Ordinal)
            || host == "erp321.com" || host.EndsWith(".erp321.com", StringComparison.Ordinal);
    }

    internal static bool Exists(string path)
    {
        return !String.IsNullOrWhiteSpace(path) && (File.Exists(Path.Combine(path, SessionFile)) || File.Exists(Path.Combine(path, AccountFile)));
    }

    internal static string Find(string savedPath)
    {
        if (File.Exists(savedPath))
        {
            var saved = File.ReadAllText(savedPath).Trim();
            if (Exists(saved)) return saved;
        }
        var locations = new[] { AppDomain.CurrentDomain.BaseDirectory, Environment.CurrentDirectory,
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "NL") };
        foreach (var location in locations)
        {
            for (var parent = new DirectoryInfo(location); parent != null; parent = parent.Parent)
            {
                foreach (var candidate in new[] { Path.Combine(parent.FullName, "礼赠登记工作台"), parent.FullName, Path.Combine(parent.FullName, "gifts-ry") })
                    if (Exists(candidate)) return candidate;
            }
        }
        return null;
    }

    private Dictionary<string, object> Decode(byte[] data, string magic, bool envelope)
    {
        if (envelope)
        {
            var header = Encoding.UTF8.GetBytes(magic);
            if (!data.Take(header.Length).SequenceEqual(header)) throw new InvalidDataException();
            data = data.Skip(header.Length).ToArray();
        }
        var clear = ProtectedData.Unprotect(data, null, DataProtectionScope.CurrentUser);
        try
        {
            var payload = Encoding.UTF8.GetString(clear);
            if (!envelope)
            {
                if (!payload.StartsWith(magic, StringComparison.Ordinal)) throw new InvalidDataException();
                payload = payload.Substring(magic.Length);
            }
            return json.Deserialize<Dictionary<string, object>>(payload);
        }
        finally { Array.Clear(clear, 0, clear.Length); }
    }

    private static object Get(Dictionary<string, object> data, string key)
    {
        object value;
        return data != null && data.TryGetValue(key, out value) ? value : null;
    }

    internal async Task<string> Restore(CoreWebView2 browser)
    {
        var filename = Path.Combine(directory, SessionFile);
        if (!File.Exists(filename)) return null;
        var snapshot = Decode(File.ReadAllBytes(filename), SessionMagic, true);
        if (!Equals(Get(snapshot, "version"), 1) || !Equals(Get(snapshot, "site"), "jushuitan")) throw new InvalidDataException();
        var cookies = Get(snapshot, "cookies") as IEnumerable;
        if (cookies != null)
        {
            var stored = browser.CookieManager;
            var existing = await Task.WhenAll(stored.GetCookiesAsync("https://www.erp321.com/"), stored.GetCookiesAsync("https://dopre.jushuitan.com/"));
            var cookieKeys = new HashSet<string>(existing.SelectMany(set => set).Select(cookie =>
                String.Join("\n", cookie.Name, cookie.Domain.TrimStart('.'), cookie.Path)));
            var now = (DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds;
            foreach (var value in cookies)
            {
                var cookie = value as Dictionary<string, object>;
                var domain = Get(cookie, "domain") as string;
                var name = Get(cookie, "name") as string;
                var path = Get(cookie, "path") as string ?? "/";
                var content = Get(cookie, "value") as string;
                if (String.IsNullOrEmpty(domain) || String.IsNullOrEmpty(name) || content == null || !IsErpDomain(domain)
                    || cookieKeys.Contains(String.Join("\n", name, domain.TrimStart('.'), path))) continue;
                var expiry = Convert.ToDouble(Get(cookie, "expires") ?? Get(cookie, "expiry") ?? -1);
                if (expiry > 0 && expiry <= now) continue;
                var fields = new Dictionary<string, object> { { "name", name }, { "value", content }, { "path", path } };
                if (domain.StartsWith(".", StringComparison.Ordinal)) fields["domain"] = domain;
                else fields["url"] = "https://" + domain + "/";
                foreach (var key in new[] { "secure", "httpOnly", "sameSite", "priority", "sourceScheme", "sourcePort", "partitionKey" })
                    if (Get(cookie, key) != null) fields[key] = cookie[key];
                if (expiry > 0) fields["expires"] = expiry;
                try { await browser.CallDevToolsProtocolMethodAsync("Network.setCookie", json.Serialize(fields)); }
                catch (ArgumentException) { }
                catch (System.Runtime.InteropServices.COMException) { }
            }
        }
        var origins = Get(snapshot, "origins") as Dictionary<string, object>;
        if (origins == null) return null;
        var valid = new Dictionary<string, object>();
        foreach (var entry in origins)
        {
            Uri uri;
            if (Uri.TryCreate(entry.Key, UriKind.Absolute, out uri) && IsErpAddress(uri) && entry.Key == uri.GetLeftPart(UriPartial.Authority))
                valid[entry.Key] = entry.Value;
        }
        if (valid.Count == 0) return null;
        return await browser.AddScriptToExecuteOnDocumentCreatedAsync(@"(() => {
          if (window !== top) return;
          const state = " + json.Serialize(valid) + @"[location.origin];
          if (!state || sessionStorage.getItem('__jstStockRestored')) return;
          for (const [key, value] of Object.entries(state.local || {}))
            if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
          for (const [key, value] of Object.entries(state.session || {}))
            if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, value);
          sessionStorage.setItem('__jstStockRestored', '1');
        })();");
    }

    internal async Task<bool> CanSignIn(CoreWebView2 browser)
    {
        if (!File.Exists(Path.Combine(directory, AccountFile))) return false;
        for (var attempt = 0; attempt < 12; attempt++)
        {
            Uri current;
            if (!Uri.TryCreate(browser.Source, UriKind.Absolute, out current) || !IsLoginAddress(current)) return false;
            if (await browser.ExecuteScriptAsync("(() => {if (!(" + VerifiedLogin + ")) return false;" + FindLogin + "return !password.value;})()") == "true")
                return true;
            await Task.Delay(250);
        }
        return false;
    }

    internal async Task<string> SignIn(CoreWebView2 browser)
    {
        var configuration = json.Deserialize<Dictionary<string, object>>(File.ReadAllText(Path.Combine(directory, AccountFile)));
        if (!Equals(Get(configuration, "version"), 1)) throw new InvalidDataException();
        var account = Get(Get(configuration, "accounts") as Dictionary<string, object>, "jushuitan") as Dictionary<string, object>;
        if (account == null) return null;
        var saved = Decode(Convert.FromBase64String((string)Get(account, "password_dpapi")), AccountMagic, false);
        var username = Get(saved, "username") as string;
        var password = Get(saved, "password") as string;
        if (!Equals(Get(saved, "site"), "jushuitan") || !Equals(username, Get(account, "username")) ||
            String.IsNullOrWhiteSpace(username) || String.IsNullOrEmpty(password)) throw new InvalidDataException();
        return await browser.ExecuteScriptAsync("(() => {if (!(" + VerifiedLogin + ")) return false;" + FindLogin + @"
          const savedUser = " + json.Serialize(username) + @";
          if (password.value || (user.value && user.value !== savedUser)) return false;
          const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          for(const [el, value] of [[user,savedUser],[password," + json.Serialize(password) + @"]]) {
            setValue.call(el, value);
            el.dispatchEvent(new Event('input', {bubbles:true}));
            el.dispatchEvent(new Event('change', {bubbles:true}));
          }
          if (!agreement.checked) return 'prepared';
          submit.click();
          return 'submitted';
        })()");
    }

    internal async Task<bool> WaitForPasswordNotice(CoreWebView2 browser)
    {
        for (var attempt = 0; attempt < 16; attempt++)
        {
            Uri current;
            if (!Uri.TryCreate(browser.Source, UriKind.Absolute, out current) || !IsLoginAddress(current)) return false;
            var result = await browser.ExecuteScriptAsync("(() => {if (!(" + VerifiedLogin + @")) return false;
              const body = document.querySelector('.tip-box .tip-body');
              const button = document.querySelector('.tip-box button.btn.btn-primary');
              if (!body || !body.getClientRects().length || body.innerText.trim() !== '注意：您的密码已经超过3个月未修改(304)，请您尽快修改密码！' ||
                  !button || button.innerText.trim() !== '确认' || button.disabled) return false;
              button.click(); return true;
            })()");
            if (result == "true") return true;
            await Task.Delay(375);
        }
        return false;
    }
}
