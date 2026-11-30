import { useCallback, useState } from "react";
import { useAsha } from "./useAsha";
import { AppBar, CommandBar, ExamplesSheet, LanguageSheet, Reply, TabBar } from "./ui/Shell";
import { Home } from "./screens/Home";
import { VisitCard } from "./screens/VisitCard";
import { Alerts } from "./screens/Alerts";
import { Registers } from "./screens/Registers";
import { TourCard } from "./ui/Tour";

const SCREENS = { home: Home, card: VisitCard, alerts: Alerts, registers: Registers } as const;
type SheetKind = "examples" | "language" | null;

export default function App() {
  const a = useAsha();
  const [sheet, setSheet] = useState<SheetKind>(null);
  const close = useCallback(() => setSheet(null), []);
  const Screen = SCREENS[a.state.screen];

  return (
    <div className="app" data-focus={a.state.focus ?? undefined} data-touring={a.state.tour !== null || undefined}>
      <AppBar a={a} onLanguage={() => setSheet("language")} />
      <main className="content">
        <Reply a={a} />
        <div className="screen" key={a.state.screen}>
          <Screen a={a} />
        </div>
      </main>
      <div className="dock">
        <TourCard a={a} />
        <CommandBar a={a} onOpen={() => setSheet("examples")} />
        <TabBar a={a} />
      </div>
      <ExamplesSheet a={a} open={sheet === "examples"} onClose={close} />
      <LanguageSheet open={sheet === "language"} onClose={close} />
    </div>
  );
}
