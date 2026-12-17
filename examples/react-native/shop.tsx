/** The three screens of Corner Shop, shared by the bare and the Expo version of the example. */
import { InsightFlow, InsightFlowMask } from "@insightflow/react-native";
import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import Svg, { Path } from "react-native-svg";

const products = [
  { id: "filter-coffee", name: "Filter coffee", price: "₹180", color: "#6f4e37" },
  { id: "masala-chai", name: "Masala chai", price: "₹120", color: "#c77f3a" },
];

function Cup({ color }: { color: string }) {
  return (
    <Svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M17 8h1a4 4 0 1 1 0 8h-1" />
      <Path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
      <Path d="M6 2v2M10 2v2M14 2v2" />
    </Svg>
  );
}

function Button({ id, title, onPress, quiet }: { id: string; title: string; onPress: () => void; quiet?: boolean }) {
  return (
    <Pressable testID={id} accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.button, quiet && styles.quiet, pressed && styles.pressed]}>
      <Text style={[styles.buttonText, quiet && styles.quietText]}>{title}</Text>
    </Pressable>
  );
}

const Page = ({ children }: { children: ReactNode }) => (
  <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    {children}
  </ScrollView>
);

export function HomeScreen({ openProduct, openCart }: { openProduct: (id: string) => void; openCart: () => void }) {
  return (
    <Page>
      <Text style={styles.title}>Corner Shop</Text>
      <InsightFlowMask>
        <View style={styles.loyalty}>
          <Text style={styles.loyaltyText}>Loyalty card 4921 8830 1177</Text>
        </View>
      </InsightFlowMask>
      {products.map((p) => (
        <Pressable key={p.id} testID={`product-${p.id}`} onPress={() => openProduct(p.id)} style={styles.row}>
          <View style={[styles.thumb, { backgroundColor: `${p.color}22` }]}>
            <Cup color={p.color} />
          </View>
          <Text style={styles.rowName}>{p.name}</Text>
          <Text style={styles.price}>{p.price}</Text>
        </Pressable>
      ))}
      <Button id="open-cart" title="Cart" onPress={openCart} />
    </Page>
  );
}

export function ProductScreen({ id }: { id: string }) {
  const [inCart, setInCart] = useState(0);
  const p = products.find((x) => x.id === id) ?? products[0];
  return (
    <Page>
      <View style={[styles.hero, { backgroundColor: p.color }]}>
        <Cup color="#fff" />
      </View>
      <Text style={styles.title}>{p.name}</Text>
      <Text style={styles.price}>{p.price}</Text>
      <Text style={styles.body}>Slow dripped through a brass filter, with hot milk on the side. Served in a steel tumbler.</Text>
      <Text style={styles.body}>In cart: {inCart}</Text>
      <Button id="add-to-cart" title="Add to cart" onPress={() => setInCart(inCart + 1)} />
      <Button id="size-guide" title="Size guide" onPress={() => {}} quiet />
    </Page>
  );
}

export function CartScreen() {
  const [coupon, setCoupon] = useState("");
  const [placed, setPlaced] = useState(false);
  return (
    <Page>
      <Text style={styles.title}>Your cart</Text>
      <View style={styles.row}>
        <Text style={styles.rowName}>Filter coffee</Text>
        <Text style={styles.price}>₹180</Text>
      </View>
      <TextInput testID="coupon" value={coupon} onChangeText={setCoupon} placeholder="Coupon code" placeholderTextColor="#998b7d" autoCapitalize="characters" autoCorrect={false} style={styles.input} />
      <Button
        id="checkout"
        title="Checkout"
        onPress={() => {
          InsightFlow.track("checkout_started", { items: 1, total: 180, currency: "INR" });
          setPlaced(true);
        }}
      />
      {placed && <Text style={styles.body}>Order placed</Text>}
      <Button id="sign-in" title="Sign in" onPress={() => InsightFlow.identify("user-42", { plan: "pro" })} quiet />
      <Button
        id="break-things"
        title="Break things"
        onPress={() => {
          throw new Error("Cart total is not a number");
        }}
        quiet
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#faf6f0" },
  content: { padding: 20, gap: 14 },
  title: { fontSize: 28, fontWeight: "700", color: "#2b211a" },
  body: { fontSize: 15, lineHeight: 22, color: "#5c4d41" },
  loyalty: { borderRadius: 10, backgroundColor: "#efe3d3", padding: 12 },
  loyaltyText: { fontSize: 14, color: "#5c4d41" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, padding: 12, borderRadius: 14, backgroundColor: "#fff", borderWidth: 1, borderColor: "#eadfd1" },
  thumb: { width: 48, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  rowName: { flex: 1, fontSize: 17, fontWeight: "600", color: "#2b211a" },
  price: { fontSize: 16, color: "#7a6a5c" },
  hero: { height: 160, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  button: { alignItems: "center", paddingVertical: 14, borderRadius: 12, backgroundColor: "#1f6f54" },
  buttonText: { fontSize: 16, fontWeight: "600", color: "#fff" },
  quiet: { backgroundColor: "transparent", borderWidth: 1, borderColor: "#1f6f54" },
  quietText: { color: "#1f6f54" },
  pressed: { opacity: 0.7 },
  input: { height: 50, borderRadius: 12, borderWidth: 1, borderColor: "#d8c9b8", paddingHorizontal: 14, fontSize: 16, color: "#2b211a", backgroundColor: "#fff" },
});
