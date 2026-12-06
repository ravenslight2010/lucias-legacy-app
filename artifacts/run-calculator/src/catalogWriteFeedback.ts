export async function runSharedCatalogWrite(
  operation: string,
  write: () => Promise<unknown>,
  reportFailure: (operation: string, error: unknown) => void,
): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (error) {
    reportFailure(operation, error);
    return false;
  }
}
