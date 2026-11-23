import { useState, type FormEvent } from "react";
import { Outlet, Link } from "react-router-dom";
import {
  Button,
  Center,
  Loader,
  Paper,
  PasswordInput,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { ADMIN_PIN_MIN_LENGTH } from "@handoff/shared";
import { useAuth } from "../store/Auth";

function PinForm() {
  const { pinSet, login, setPin } = useAuth();
  const [pin, setPinValue] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const firstTime = !pinSet;
  const tooShort = firstTime && pin.length < ADMIN_PIN_MIN_LENGTH;
  const mismatch = firstTime && confirm.length > 0 && confirm !== pin;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pin || tooShort || (firstTime && confirm !== pin)) return;
    setBusy(true);
    setError(null);
    try {
      if (firstTime) await setPin(pin);
      else await login(pin);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in");
      setPinValue("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Center mih="100vh" p="md">
      <Paper w={360} p="xl">
        <form onSubmit={submit}>
          <Stack>
            <div>
              <Title order={3}>{firstTime ? "Set an admin PIN" : "Admin"}</Title>
              <Text size="sm" c="dimmed">
                {firstTime
                  ? `Choose a PIN of at least ${ADMIN_PIN_MIN_LENGTH} characters. It protects every admin page.`
                  : "Enter the admin PIN to continue."}
              </Text>
            </div>
            <PasswordInput
              label="PIN"
              value={pin}
              onChange={(e) => setPinValue(e.currentTarget.value)}
              autoFocus
              autoComplete={firstTime ? "new-password" : "current-password"}
              error={firstTime && pin.length > 0 && tooShort ? "Too short" : undefined}
            />
            {firstTime && (
              <PasswordInput
                label="Confirm PIN"
                value={confirm}
                onChange={(e) => setConfirm(e.currentTarget.value)}
                autoComplete="new-password"
                error={mismatch ? "PINs don't match" : undefined}
              />
            )}
            {error && (
              <Text size="sm" c="red">
                {error}
              </Text>
            )}
            <Button
              type="submit"
              loading={busy}
              disabled={!pin || tooShort || (firstTime && confirm !== pin)}
            >
              {firstTime ? "Set PIN" : "Sign in"}
            </Button>
            <Text size="xs" c="dimmed" ta="center" component={Link} to="/">
              Back to the controls
            </Text>
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}

export function AdminGate() {
  const { role, loading } = useAuth();
  if (loading) {
    return (
      <Center mih="100vh">
        <Loader />
      </Center>
    );
  }
  return role === "admin" ? <Outlet /> : <PinForm />;
}
