/** Corner Shop in plain React Native with React Navigation. */
import { InsightFlow } from "@insightflow/react-native";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { CartScreen, HomeScreen, ProductScreen } from "./shop";
import { host, projectId } from "./insightflow.json";

type Screens = { Home: undefined; Product: { id: string }; Cart: undefined };
const Stack = createNativeStackNavigator<Screens>();

function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: "#f3eadf" }, headerTintColor: "#2b211a" }}>
        <Stack.Screen name="Home" options={{ title: "Shop" }}>
          {({ navigation }) => <HomeScreen openProduct={(id) => navigation.navigate("Product", { id })} openCart={() => navigation.navigate("Cart")} />}
        </Stack.Screen>
        <Stack.Screen name="Product">{({ route }) => <ProductScreen id={route.params.id} />}</Stack.Screen>
        <Stack.Screen name="Cart" component={CartScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default InsightFlow.wrap(App, {
  projectId,
  apiHost: host,
  app: { id: "dev.insightflow.cornershop", version: "1.2.3", build: "45" },
  debug: true,
});
