import { Empty, Screen } from "@app-kit/ui";

export function NoEncontrada() {
  return (
    <Screen title="No encontrada">
      <Empty text="Esta página no existe." action={{ label: "Ir al inicio", to: "/" }} />
    </Screen>
  );
}
