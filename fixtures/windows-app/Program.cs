// VisualGuard acceptance fixture: a WinForms window with deliberate defects.
using System.Drawing;
using System.Windows.Forms;

ApplicationConfiguration.Initialize();
var window = new Form { Text = "VisualGuard Demo", Width = 1280, Height = 800, StartPosition = FormStartPosition.Manual };
void Add(Control control, int x, int y, int width = 160, int height = 36)
{
    control.SetBounds(x, y, width, height);
    window.Controls.Add(control);
}
Add(new Label { Text = "Customer name" }, 20, 20);
Add(new TextBox { Name = "named" }, 200, 20);
Add(new TextBox { Name = "unnamed" }, 20, 220);                 // defect: no label (A11Y-002)
Add(new Button { Name = "icon", Text = "" }, 20, 80, 40, 40);    // defect: no accessible name (A11Y-001)
Add(new Button { Name = "save", Text = "Save draft" }, 200, 80);
Add(new Button { Name = "cover", Text = "Preview" }, 290, 90);   // defect: overlaps Save draft (LAY-003)
var details = new Button { Name = "details", Text = "Details" };
details.Click += (_, _) => window.Controls.Add(new Label { Text = "Details opened", Left = 20, Top = 300, Width = 300 });
Add(details, 20, 150);
var crash = new Button { Name = "crash", Text = "Crash" };
crash.Click += (_, _) => Environment.Exit(3);                    // defect: the process dies (RUN-002)
Add(crash, 200, 150);
Add(new Button { Name = "wide", Text = "Far right" }, 700, 150); // partly outside an 800px window (LAY-002)
Application.Run(window);
