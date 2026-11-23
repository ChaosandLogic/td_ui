import { NavLink as RouterNavLink, Outlet, useLocation } from "react-router-dom";
import {
  AppShell,
  Badge,
  Group,
  NavLink,
  Stack,
  Text,
  Title,
  Indicator,
} from "@mantine/core";
import {
  IconBroadcast,
  IconCalendarEvent,
  IconDeviceDesktop,
  IconAdjustments,
  IconActivity,
  IconBookmark,
  IconPlaylist,
  IconDeviceMobile,
  IconLogout,
} from "@tabler/icons-react";
import { useLive } from "../store/LiveStore";
import { useAuth } from "../store/Auth";

const links = [
  { to: "/admin", label: "Live", icon: IconBroadcast, end: true },
  { to: "/admin/presets", label: "Presets", icon: IconBookmark },
  { to: "/admin/playlists", label: "Playlists", icon: IconPlaylist },
  { to: "/admin/schedule", label: "Schedule", icon: IconCalendarEvent },
  { to: "/admin/config", label: "Config", icon: IconAdjustments },
  { to: "/admin/status", label: "Status", icon: IconActivity },
];

function StatusDot({
  ok,
  warn,
  label,
}: {
  ok: boolean;
  warn?: boolean;
  label: string;
}) {
  const color = ok ? "teal" : warn ? "yellow" : "red";
  return (
    <Group gap="xs" wrap="nowrap">
      <Indicator color={color} size={8} processing={ok} />
      <Text size="xs" c="dimmed">
        {label}
      </Text>
    </Group>
  );
}

export function Layout() {
  const { health, connected } = useLive();
  const { logout } = useAuth();
  const location = useLocation();

  return (
    <AppShell
      navbar={{ width: 240, breakpoint: "sm" }}
      padding="lg"
      styles={{
        main: { minHeight: "100vh" },
        navbar: {
          background: "rgba(16, 18, 22, 0.88)",
          backdropFilter: "blur(12px)",
          borderRight: "1px solid var(--mantine-color-dark-4)",
        },
      }}
    >
      <AppShell.Navbar p="md">
        <AppShell.Section>
          <Title order={2} fw={700} style={{ letterSpacing: "-0.03em" }}>
            Touch{" "}
            <Text span c="teal" inherit>
              Manager
            </Text>
          </Title>
        </AppShell.Section>

        <AppShell.Section grow mt="lg">
          <Stack gap={4}>
            {links.map((link) => {
              const active = link.end
                ? location.pathname === link.to
                : location.pathname.startsWith(link.to);
              return (
                <NavLink
                  key={link.to}
                  component={RouterNavLink}
                  to={link.to}
                  end={link.end}
                  label={link.label}
                  leftSection={<link.icon size={18} stroke={1.5} />}
                  active={active}
                  color="teal"
                />
              );
            })}
          </Stack>
        </AppShell.Section>

        <AppShell.Section mb="sm">
          <Stack gap={4}>
            <NavLink
              component={RouterNavLink}
              to="/"
              label="End-user view"
              leftSection={<IconDeviceMobile size={18} stroke={1.5} />}
            />
            <NavLink
              component="button"
              label="Sign out"
              leftSection={<IconLogout size={18} stroke={1.5} />}
              onClick={() => void logout()}
            />
          </Stack>
        </AppShell.Section>

        <AppShell.Section>
          <Stack
            gap="xs"
            p="sm"
            style={{
              border: "1px solid var(--mantine-color-dark-4)",
              borderRadius: "var(--mantine-radius-md)",
              background: "rgba(26, 27, 30, 0.9)",
            }}
          >
            <Group justify="space-between">
              <Text size="xs" fw={600} tt="uppercase" c="dimmed">
                Health
              </Text>
              <Badge size="xs" variant="light" color={connected ? "teal" : "red"}>
                {connected ? "online" : "offline"}
              </Badge>
            </Group>
            <StatusDot ok={connected} label={`Web ${connected ? "online" : "offline"}`} />
            <StatusDot
              ok={health.tdConnected}
              warn={!health.tdConnected}
              label={`TD ${health.tdConnected ? "linked" : "disconnected"}`}
            />
            <StatusDot
              ok={health.oscReady}
              label={`OSC ${health.oscReady ? "ready" : "down"}`}
            />
            <Group gap={6} mt={4}>
              <IconDeviceDesktop size={14} stroke={1.5} color="var(--mantine-color-dimmed)" />
              <Text size="xs" c="dimmed">
                Anim {health.animationFps || health.previewFps || "—"} · Viz{" "}
                {health.visualisationFps || "—"}
              </Text>
            </Group>
          </Stack>
        </AppShell.Section>
      </AppShell.Navbar>

      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
