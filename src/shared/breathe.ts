/** Lets everything else that waits have its turn: a press, a picture, a message from the audio thread. */
export const breathe = (): Promise<void> => new Promise((done) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); done(); };
  port2.postMessage(null);
});
