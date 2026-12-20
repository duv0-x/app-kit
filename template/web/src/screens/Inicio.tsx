import { Empty, Screen } from "@app-kit/ui";

// The first screen: replace it with the app's (its docs/design.md, once there is one).
export function Inicio() {
  return (
    <Screen title="Inicio">
      <Empty text="Aún no hay nada aquí." action={{ label: "Ir a Ajustes", to: "/ajustes" }} />
    </Screen>
  );
}
