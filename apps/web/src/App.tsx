import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AdminGate } from "./components/AdminGate";
import { LivePage } from "./pages/LivePage";
import { PresetsPage } from "./pages/PresetsPage";
import { PlaylistsPage } from "./pages/PlaylistsPage";
import { SchedulePage } from "./pages/SchedulePage";
import { ConfigPage } from "./pages/ConfigPage";
import { StatusPage } from "./pages/StatusPage";
import { UserPage } from "./pages/UserPage";

export function App() {
  return (
    <Routes>
      <Route index element={<UserPage />} />
      <Route path="admin" element={<AdminGate />}>
        <Route element={<Layout />}>
          <Route index element={<LivePage />} />
          <Route path="presets" element={<PresetsPage />} />
          <Route path="playlists" element={<PlaylistsPage />} />
          <Route path="schedule" element={<SchedulePage />} />
          <Route path="config" element={<ConfigPage />} />
          <Route path="status" element={<StatusPage />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
