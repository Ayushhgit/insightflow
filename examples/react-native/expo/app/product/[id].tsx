import { useLocalSearchParams } from "expo-router";
import { ProductScreen } from "../../shop";

export default function Product() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ProductScreen id={id} />;
}
