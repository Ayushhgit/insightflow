/** Corner Shop with Expo Router. The app's id and version come from app.json by themselves. */
import { InsightFlow } from "@insightflow/react-native";
import { Stack } from "expo-router";
import { host, projectId } from "../insightflow.json";

function RootLayout() {
  return (
    <Stack screenOptions={{ headerStyle: { backgroundColor: "#f3eadf" }, headerTintColor: "#2b211a" }}>
      <Stack.Screen name="index" options={{ title: "Shop" }} />
      <Stack.Screen name="product/[id]" options={{ title: "Product" }} />
      <Stack.Screen name="cart" options={{ title: "Cart" }} />
    </Stack>
  );
}

export default InsightFlow.wrap(RootLayout, { projectId, apiHost: host, debug: true });
