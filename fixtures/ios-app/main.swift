// VisualGuard acceptance fixture: an iOS screen with deliberate defects.
import UIKit

final class ViewController: UIViewController {
    private func button(_ title: String, _ frame: CGRect) -> UIButton {
        let button = UIButton(type: .system)
        button.setTitle(title, for: .normal)
        button.frame = frame
        button.backgroundColor = .systemGray5
        view.addSubview(button)
        return button
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        let named = UITextField(frame: CGRect(x: 16, y: 90, width: 240, height: 48))
        named.placeholder = "Customer name"
        named.borderStyle = .roundedRect
        view.addSubview(named)
        let unnamed = UITextField(frame: CGRect(x: 16, y: 150, width: 240, height: 48))  // defect: no label
        unnamed.borderStyle = .roundedRect
        view.addSubview(unnamed)
        _ = button("", CGRect(x: 16, y: 220, width: 64, height: 48))                      // defect: no name
        _ = button("Save draft", CGRect(x: 16, y: 290, width: 140, height: 48))
        _ = button("Preview", CGRect(x: 80, y: 300, width: 140, height: 48))              // defect: overlap
        _ = button("x", CGRect(x: 280, y: 220, width: 24, height: 24))                    // defect: small target
        button("Details", CGRect(x: 16, y: 380, width: 140, height: 48)).addAction(UIAction { [weak self] _ in
            let label = UILabel(frame: CGRect(x: 16, y: 520, width: 240, height: 30))
            label.text = "Details opened"
            self?.view.addSubview(label)
        }, for: .touchUpInside)
        button("Crash", CGRect(x: 180, y: 380, width: 140, height: 48)).addAction(UIAction { _ in
            fatalError("deliberate fixture crash")
        }, for: .touchUpInside)
    }
}

final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        window = UIWindow(frame: UIScreen.main.bounds)
        window?.rootViewController = ViewController()
        window?.makeKeyAndVisible()
        return true
    }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(AppDelegate.self))
