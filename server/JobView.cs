using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

// One taskbar search window, controlled only over the launcher's private pipes.
// No debugging port, browser profile discovery, account data or network logging.
internal sealed class JobView : Form
{
    private readonly Panel view = new Panel();
    private CoreWebView2Controller controller;
    private Rectangle viewport;
    private readonly Label banner = new Label();
    private readonly JavaScriptSerializer json = new JavaScriptSerializer();
    private readonly string profile;
    private readonly StreamReader input;
    private readonly StreamWriter output;
    private CoreWebView2 browser;
    private bool started, navigating, failed;
    private string prompt;
    private bool minimizeAfterPrompt;
    private int httpStatus, revision;
    private ulong navigationId;
    private DateTime settled;

    private JobView(string directory, StreamReader reader, StreamWriter writer)
    {
        profile = directory;
        input = reader;
        output = writer;
        Text = "职航 · BOSS 直聘职位搜索";
        StartPosition = FormStartPosition.CenterScreen;
        Rectangle screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        Size = new Size(Math.Min(1280, screen.Width), Math.Min(870, screen.Height));
        MinimumSize = new Size(500, 360);
        banner.Dock = DockStyle.Top;
        banner.Height = 42;
        banner.Padding = new Padding(14, 0, 10, 0);
        banner.TextAlign = ContentAlignment.MiddleLeft;
        banner.Font = SystemFonts.MessageBoxFont;
        banner.BackColor = Color.FromArgb(232, 248, 247);
        banner.ForeColor = Color.FromArgb(14, 95, 98);
        banner.Text = "正在准备职航搜索窗口…";
        view.Dock = DockStyle.Fill;
        Controls.Add(view);
        Controls.Add(banner);
        UpdateViewport(this, EventArgs.Empty);
        // Use the normal viewport captured above, even on the very first load.
        WindowState = FormWindowState.Minimized;
        view.Resize += UpdateViewport;
        Resize += UpdateViewport;
        LocationChanged += (sender, e) =>
        {
            if (controller != null && WindowState != FormWindowState.Minimized)
                controller.NotifyParentWindowPositionChanged();
        };
        FormClosed += (sender, e) =>
        {
            if (controller != null) controller.Close();
            controller = null;
        };
        Shown += Run;
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    // Keep the last usable layout even if the form is minimized while the
    // runtime starts. A zero-sized viewport can stall lazy lists and scrolling.
    private void UpdateViewport(object sender, EventArgs args)
    {
        if (WindowState == FormWindowState.Minimized || view.Width <= 0 || view.Height <= 0) return;
        viewport = view.ClientRectangle;
        if (controller != null && controller.Bounds != viewport) controller.Bounds = viewport;
    }

    private void Display(string state)
    {
        switch (state)
        {
            case "loading": banner.Text = "正在加载 BOSS 直聘职位页…"; break;
            case "login":
            case "verify": banner.Text = "请在官网完成登录或验证，再回到职航点「继续任务」。"; break;
            case "limit": banner.Text = "官网提示访问受限，请回到职航停止本次搜索。"; break;
            case "changed":
            case "unknown": banner.Text = "页面未加载成功或已切换，请核对当前页面并回到职航查看任务。"; break;
            default:
                banner.Text = prompt == null
                    ? "职航正在搜岗。可随时最小化，遇到登录或验证会自动显示此窗口。"
                    : "完成登录或验证后，请回到职航点「继续任务」。";
                break;
        }
    }

    private void ShowForUser()
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        BringToFront();
        Activate();
        controller.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
    }

    // React only to a confirmed result sent to the search loop, never to a
    // transient navigation event, a guest header or a passive sign-in invite.
    private string PageResult(string state, Dictionary<string, object> reply = null)
    {
        if (state == "login" || state == "verify")
        {
            if (prompt != state)
            {
                prompt = state;
                if (WindowState == FormWindowState.Minimized) minimizeAfterPrompt = true;
                // A foreground restriction must not swallow a login/verify result.
                try { ShowForUser(); } catch (Exception) { }
            }
        }
        else if (state == "ready" || state == "empty" || state == "advanced" || state == "end")
        {
            // While paused the dashboard sends no list commands. Only shrink
            // a window we restored, after Continue actually cleared the gate.
            prompt = null;
            if (minimizeAfterPrompt)
            {
                minimizeAfterPrompt = false;
                WindowState = FormWindowState.Minimized;
            }
        }
        Display(state);
        if (reply == null) reply = new Dictionary<string, object> { { "state", state } };
        if (WindowState == FormWindowState.Minimized)
        {
            reply["minimized"] = true;
            if (state == "ready") reply["rendering"] = controller.IsVisible && !controller.Bounds.IsEmpty;
        }
        return json.Serialize(reply);
    }

    private static string State(string value)
    {
        return "{\"state\":\"" + value + "\"}";
    }

    private static Uri Official(string address)
    {
        Uri uri;
        if (String.IsNullOrEmpty(address) || address.Contains("\\") ||
            !Uri.TryCreate(address, UriKind.Absolute, out uri) ||
            uri.Scheme != Uri.UriSchemeHttps || !uri.IsDefaultPort || uri.UserInfo.Length != 0 ||
            (uri.Host != "www.zhipin.com" && uri.Host != "login.zhipin.com")) return null;
        return uri;
    }

    private static bool SearchUrl(string address)
    {
        if (address == null || address.Length > 750 || Official(address) == null) return false;
        Match match = Regex.Match(address,
            @"\Ahttps://www\.zhipin\.com/web/geek/jobs\?city=[0-9]{9}&query=([^&#\s]+)\z");
        if (!match.Success) return false;
        string term = Uri.UnescapeDataString(match.Groups[1].Value.Replace("+", " "));
        return Regex.IsMatch(term, @"\A[A-Za-z\u3400-\u9fff0-9 +#./&()_-]{1,44}\z") &&
               Regex.IsMatch(term, @"[A-Za-z\u3400-\u9fff]") && !term.Contains("//");
    }

    private void Configure()
    {
        CoreWebView2Settings settings = browser.Settings;
        settings.AreHostObjectsAllowed = false;
        settings.IsWebMessageEnabled = false;
        settings.AreDevToolsEnabled = false;
        settings.AreDefaultContextMenusEnabled = false;
        settings.IsPasswordAutosaveEnabled = false;
        settings.IsGeneralAutofillEnabled = false;
        browser.NewWindowRequested += (sender, e) => { e.Handled = true; };
        browser.DownloadStarting += (sender, e) => { e.Cancel = true; e.Handled = true; };
        browser.LaunchingExternalUriScheme += (sender, e) => { e.Cancel = true; };
        browser.PermissionRequested += (sender, e) => { e.State = CoreWebView2PermissionState.Deny; };
        browser.NavigationStarting += (sender, e) =>
        {
            revision++;
            navigationId = e.NavigationId;
            httpStatus = 0;
            failed = Official(e.Uri) == null;
            navigating = !failed;
            if (failed) e.Cancel = true;
            Display(failed ? "changed" : "loading");
        };
        browser.SourceChanged += (sender, e) => { revision++; settled = DateTime.UtcNow; };
        browser.ContentLoading += (sender, e) =>
        {
            if (e.NavigationId == navigationId && e.IsErrorPage) failed = true;
        };
        // A slow image or analytics request may delay NavigationCompleted
        // indefinitely. After DOMContentLoaded and the settling interval,
        // permit only the same origin- and document-checked list operations.
        browser.DOMContentLoaded += (sender, e) =>
        {
            if (e.NavigationId != navigationId) return;
            navigating = false;
            settled = DateTime.UtcNow;
            Display(Blocked(false));
        };
        browser.NavigationCompleted += (sender, e) =>
        {
            if (e.NavigationId != navigationId) return;
            if (navigating) settled = DateTime.UtcNow;
            navigating = false;
            failed = failed || !e.IsSuccess;
            httpStatus = e.HttpStatusCode;
            Display(Blocked(false));
        };
    }

    // Check before and after every script. A result from a document that was
    // replaced or redirected while the script ran must never reach the app.
    private string Blocked(bool waitForRender = true)
    {
        Uri uri = Official(browser.Source);
        // Report a challenge as soon as its URL is known, even if its own
        // scripts delay DOMContentLoaded. Only list reads wait for rendering.
        string path = uri == null ? "" : uri.AbsolutePath;
        if (Regex.IsMatch(path, @"/(?:verify|security|captcha|challenge|safety-check)(?:[./_-]|$)", RegexOptions.IgnoreCase))
            return "verify";
        if (httpStatus == 403 || httpStatus == 429 ||
            Regex.IsMatch(path, @"/(?:access-denied|forbidden|rate-limit)(?:[./]|$)", RegexOptions.IgnoreCase))
            return "limit";
        if (httpStatus == 401 || (uri != null && uri.Host == "login.zhipin.com") ||
            Regex.IsMatch(path, @"/(?:login|signin|sign-in|web/user)(?:[./]|$)", RegexOptions.IgnoreCase))
            return "login";
        if (navigating || (waitForRender && (DateTime.UtcNow - settled).TotalMilliseconds < 300)) return "loading";
        if (failed || httpStatus >= 500) return "network";
        if (httpStatus >= 400 || !Regex.IsMatch(path, @"\A/(?:web/geek/jobs?|c[0-9]{9})/?\z"))
            return "changed";
        return null;
    }

    private async Task<string> HandleRequest(Dictionary<string, string> request)
    {
        string action;
        if (request == null || !request.TryGetValue("action", out action)) return State("unknown");
        if (action == "close") return null;
        if (action == "focus")
        {
            ShowForUser();
            return State("focused");
        }
        if (action == "open")
        {
            string url;
            if (!request.TryGetValue("url", out url) || !SearchUrl(url)) return State("changed");
            string blocked = started ? Blocked() : null;
            if (blocked != null) return PageResult(blocked);
            navigating = true;
            try
            {
                browser.Navigate(url);
                started = true;
            }
            catch
            {
                navigating = false;
                throw;
            }
            return State("opened");
        }
        string script;
        if ((action != "read" && action != "advance") ||
            !request.TryGetValue("script", out script) || String.IsNullOrEmpty(script)) return State("unknown");
        string reason = Blocked();
        if (reason != null) return PageResult(reason);
        int before = revision;
        string result = await browser.ExecuteScriptAsync(script);
        reason = Blocked();
        if (reason != null || before != revision) return PageResult(reason ?? "loading");
        var reply = json.DeserializeObject(result) as Dictionary<string, object>;
        if (reply == null || !reply.ContainsKey("state") || !(reply["state"] is string)) return State("unknown");
        return PageResult((string)reply["state"], reply);
    }

    private async void Run(object sender, EventArgs args)
    {
        bool connected = false;
        try
        {
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed) return;
            // The WinForms WebView2 wrapper hides its renderer on minimize.
            // Host the controller directly: Windows still minimizes the form,
            // while the same document continues timers, layout and animation.
            controller = await environment.CreateCoreWebView2ControllerAsync(view.Handle);
            if (IsDisposed) { controller.Close(); return; }
            controller.Bounds = viewport;
            controller.IsVisible = true;
            browser = controller.CoreWebView2;
            Configure();
            banner.Text = "搜索窗口已连接，正在等待职航的搜索任务…";
            output.WriteLine(State("connected"));
            connected = true;
            while (!IsDisposed)
            {
                string line = await Task.Run(() => input.ReadLine());
                if (line == null || IsDisposed) break;
                string response;
                try
                {
                    response = await HandleRequest(json.Deserialize<Dictionary<string, string>>(line));
                }
                catch (Exception) { response = PageResult(navigating ? "loading" : "unknown"); }
                if (response == null) break;
                await Task.Run(() => output.WriteLine(response));
            }
        }
        catch (Exception)
        {
            if (!connected) try { output.WriteLine(State("unavailable")); } catch (IOException) { }
        }
        finally { if (!IsDisposed) Close(); }
    }

    [STAThread]
    private static void Main(string[] args)
    {
        var encoding = new UTF8Encoding(false);
        using (var writer = new StreamWriter(Console.OpenStandardOutput(), encoding))
        {
            writer.AutoFlush = true;
            writer.NewLine = "\n";
            try
            {
                if (args.Length != 1 || !Path.IsPathRooted(args[0]))
                {
                    writer.WriteLine(State("unavailable"));
                    return;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using (var reader = new StreamReader(Console.OpenStandardInput(), encoding))
                using (var window = new JobView(args[0], reader, writer))
                    Application.Run(window);
            }
            catch (Exception) { try { writer.WriteLine(State("unavailable")); } catch (IOException) { } }
        }
    }
}
