import { Controller } from './controller.ts';

// A MessageChannel yields to incoming commands without the 4 ms timer clamp.
const channel = new MessageChannel();
const queue: (() => void)[] = [];
channel.port1.onmessage = () => queue.shift()?.();

const controller = new Controller({
  post: (event, transfer) => self.postMessage(event, { transfer }),
  now: () => performance.now(),
  defer: (task, delayMs) => {
    if (delayMs > 0) {
      setTimeout(task, delayMs);
    } else {
      queue.push(task);
      channel.port2.postMessage(null);
    }
  },
});

self.onmessage = (message: MessageEvent<unknown>) => controller.receive(message.data);
