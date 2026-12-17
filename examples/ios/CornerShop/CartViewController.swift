import InsightFlow
import UIKit

/// UIKit: reports itself as "Cart".
final class CartViewController: UIViewController, UITextFieldDelegate {
    private let coupon = UITextField()
    private let status = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Cart"
        view.backgroundColor = .systemBackground
        navigationItem.largeTitleDisplayMode = .never

        coupon.placeholder = "Coupon code"
        coupon.borderStyle = .roundedRect
        coupon.autocorrectionType = .no
        coupon.returnKeyType = .done
        coupon.accessibilityIdentifier = "coupon"
        coupon.delegate = self
        coupon.heightAnchor.constraint(equalToConstant: 48).isActive = true

        status.text = "1 × Filter coffee, ₹180"
        status.font = .preferredFont(forTextStyle: .title3)

        let stack = UIStackView(arrangedSubviews: [
            status,
            coupon,
            UIButton.filled("Checkout", id: "checkout", color: .systemGreen) { [weak self] in self?.checkOut() },
            UIButton.filled("Sign in", id: "sign-in", color: .systemBlue) { Account.signIn() },
            UIButton.filled("Break things", id: "break-things", color: .systemRed) { CartViewController.breakThings() },
        ])
        stack.axis = .vertical
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 20),
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20),
        ])
    }

    private func checkOut() {
        InsightFlow.track("checkout_started", ["items": 1, "total": 180, "currency": "INR"])
        status.text = "Order placed"
    }

    static func breakThings() {
        // IF_TRAP: the way Swift code fails, which no exception handler gets to see.
        if ProcessInfo.processInfo.environment["IF_TRAP"] != nil { fatalError("Cart total is not a number") }
        NSException(name: .genericException, reason: "Cart total is not a number", userInfo: nil).raise()
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        textField.resignFirstResponder()
    }
}
