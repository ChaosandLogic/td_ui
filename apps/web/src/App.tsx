import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { LivePage } from "./pages/LivePage";
import { PresetsPage } from "./pages/PresetsPage";
import { PlaylistsPage } from "./pages/PlaylistsPage";
import { SchedulePage } from "./pages/SchedulePage";
import { ConfigPage } from "./pages/ConfigPage";
import { StatusPage } from "./pages/StatusPage";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<LivePage />} />
        <Route path="presets" element={<PresetsPage />} />
        <Route path="playlists" element={<PlaylistsPage />} />
        <Route path="schedule" element={<SchedulePage />} />
        <Route path="config" element={<ConfigPage />} />
        <Route path="status" element={<StatusPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
