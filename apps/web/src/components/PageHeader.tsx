import { Stack, Text, Title } from "@mantine/core";

export function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <Stack gap={4} mb="lg">
      <Title order={1} style={{ letterSpacing: "-0.03em" }}>
        {title}
      </Title>
      <Text c="dimmed" size="sm">
        {subtitle}
      </Text>
    </Stack>
  );
}
