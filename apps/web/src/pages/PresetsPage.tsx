import { Text } from "@mantine/core";
import { Link } from "react-router-dom";
import { LookPresetsPanel } from "../components/LookPresetsPanel";
import { PageHeader } from "../components/PageHeader";

export function PresetsPage() {
  return (
    <>
      <PageHeader
        title="Presets"
        subtitle="Browse and recall saved looks. Create new ones from Live so you can see the preview while saving."
      />

      <Text size="sm" c="dimmed" mb="md">
        To snapshot the current look, open{" "}
        <Text span component={Link} to="/admin" c="teal">
          Live
        </Text>
        , tune with the preview visible, then use Save current.
      </Text>

      <LookPresetsPanel showSave={false} title="Library" />
    </>
  );
}
