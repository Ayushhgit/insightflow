import InsightFlow
import SwiftUI
import UIKit

struct Drink {
    let id, name, price: String
    let color: UIColor

    static let all = [
        Drink(id: "filter-coffee", name: "Filter coffee", price: "₹180", color: .brown),
        Drink(id: "masala-chai", name: "Masala chai", price: "₹120", color: .systemOrange),
    ]
}

/// UIKit: reports itself as "Home", after the name of the class.
final class HomeViewController: UITableViewController {
    init() {
        super.init(style: .insetGrouped)
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Corner Shop"
        navigationController?.navigationBar.prefersLargeTitles = true
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "drink")
        tableView.tableHeaderView = framed(loyaltyCard(), height: 110)
        tableView.tableFooterView = framed(cartButton(), height: 90)
    }

    /// Nobody but the customer should see this: a block takes its place in pictures.
    private func loyaltyCard() -> UIView {
        let card = UILabel()
        card.text = "Loyalty card 4921 8830 1177"
        card.textAlignment = .center
        card.textColor = .white
        card.font = .preferredFont(forTextStyle: .headline)
        card.backgroundColor = .systemIndigo
        card.layer.cornerRadius = 16
        card.clipsToBounds = true
        card.insightFlowMasked = true
        return card
    }

    private func cartButton() -> UIView {
        UIButton.filled("Cart", id: "open-cart", color: .systemIndigo) { [weak self] in
            self?.navigationController?.pushViewController(CartViewController(), animated: true)
        }
    }

    /// The table makes its header and footer as wide as itself; what is in them keeps its distance from the edges.
    private func framed(_ content: UIView, height: CGFloat) -> UIView {
        let frame = UIView(frame: CGRect(x: 0, y: 0, width: 320, height: height))
        content.translatesAutoresizingMaskIntoConstraints = false
        frame.addSubview(content)
        let edges = [
            content.topAnchor.constraint(equalTo: frame.topAnchor, constant: 20),
            content.bottomAnchor.constraint(equalTo: frame.bottomAnchor, constant: -20),
            content.leadingAnchor.constraint(equalTo: frame.leadingAnchor, constant: 20),
            content.trailingAnchor.constraint(equalTo: frame.trailingAnchor, constant: -20),
        ]
        // Not quite required: before its first layout the table is not wide enough for them.
        edges.forEach { $0.priority = UILayoutPriority(999) }
        NSLayoutConstraint.activate(edges)
        return frame
    }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        Drink.all.count
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let drink = Drink.all[indexPath.row]
        let cell = tableView.dequeueReusableCell(withIdentifier: "drink", for: indexPath)
        var content = UIListContentConfiguration.valueCell()
        content.text = drink.name
        content.secondaryText = drink.price
        content.image = UIImage(systemName: "cup.and.saucer.fill")
        content.imageProperties.tintColor = drink.color
        cell.contentConfiguration = content
        cell.accessoryType = .disclosureIndicator
        cell.accessibilityIdentifier = "product-\(drink.id)"
        return cell
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        let product = UIHostingController(rootView: ProductView(drink: Drink.all[indexPath.row]))
        navigationController?.pushViewController(product, animated: true)
    }
}
