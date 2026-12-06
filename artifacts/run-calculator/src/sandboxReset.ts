export async function resetSandboxAndReload(
  reset: () => Promise<unknown>,
  reload: () => void,
  onError: (error: unknown) => void,
): Promise<boolean> {
  try {
    await reset();
    reload();
    return true;
  } catch (error) {
    onError(error);
    return false;
  }
}
