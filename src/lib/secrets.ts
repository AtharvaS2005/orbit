import { isTauri } from "../db/driver";

/**
 * Secrets go to the OS credential store (Windows Credential Manager / macOS
 * Keychain / Secret Service) via Rust commands. In browser dev mode there is no
 * keychain, so we fall back to sessionStorage (cleared when the tab closes).
 */
export async function setSecret(key: string, value: string): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("set_secret", { key, value });
  } else sessionStorage.setItem(`orbit:${key}`, value);
}

export async function getSecret(key: string): Promise<string | null> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return (await invoke<string | null>("get_secret", { key })) ?? null;
  }
  return sessionStorage.getItem(`orbit:${key}`);
}

export async function deleteSecret(key: string): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("delete_secret", { key });
  } else sessionStorage.removeItem(`orbit:${key}`);
}
