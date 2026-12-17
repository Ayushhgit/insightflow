import { router } from "expo-router";
import { HomeScreen } from "../shop";

export default function Home() {
  return <HomeScreen openProduct={(id) => router.push(`/product/${id}`)} openCart={() => router.push("/cart")} />;
}
