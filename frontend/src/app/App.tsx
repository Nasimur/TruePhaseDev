import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./AppShell";
import { OverviewPage } from "../pages/OverviewPage";
import { ComingSoonPage } from "../pages/ComingSoonPage";
import { CalendarPage } from "../pages/CalendarPage";
import { DemoPage } from "../pages/DemoPage";

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<OverviewPage />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="insights" element={<ComingSoonPage kind="insights" />} />
        <Route path="settings" element={<ComingSoonPage kind="settings" />} />
        {/* Not linked anywhere: presenters open /demo directly. */}
        <Route path="demo" element={<DemoPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
