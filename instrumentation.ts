// Loads the embedding model in the background once the server has started,
// so the first search doesn't wait for it and the app answers on its port at once.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  setTimeout(async () => {
    const { warmUp } = await import('./lib/embed')
    warmUp()
  }, 2000)
}
