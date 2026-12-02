/** Optional iframe adapter: only geometry is shared with the trusted parent. */
type Attachment = {
  space: "prototype";
  selector?: string;
  offsetX?: number;
  offsetY?: number;
  documentX?: number;
  documentY?: number;
};
type Watched = { id: string; anchor: Attachment };
const unit = (value: number) => Math.max(0, Math.min(1, value));

export function attachCommentAnchors(origin: string) {
  let watched: Watched[] = [],
    frame = 0,
    previous = "";
  function selectorFor(element: Element): string {
    if (element.id) return `#${CSS.escape(element.id)}`;
    if (element.hasAttribute("data-sandbox-start"))
      return "[data-sandbox-start]";
    for (const name of element.classList) {
      const selector = `${element.tagName.toLowerCase()}.${CSS.escape(name)}`;
      if (document.querySelectorAll(selector).length === 1) return selector;
    }
    const parts: string[] = [];
    let current: Element | null = element;
    while (
      current &&
      current !== document.documentElement &&
      parts.length < 10
    ) {
      const node: Element = current;
      const siblings = node.parentElement
        ? [...node.parentElement.children].filter(
            (child) => child.tagName === node.tagName,
          )
        : [node];
      parts.unshift(
        `${node.tagName.toLowerCase()}:nth-of-type(${siblings.indexOf(node) + 1})`,
      );
      current = node.parentElement;
    }
    return parts.join(" > ");
  }
  function capture(x: number, y: number): Attachment {
    const px = unit(x) * innerWidth,
      py = unit(y) * innerHeight;
    const hit = document.elementFromPoint(px, py);
    const target =
      hit?.closest(
        "[data-comment-anchor],button,a,input,textarea,select,img,canvas,svg,h1,h2,h3,p",
      ) || hit;
    const anchor: Attachment = {
      space: "prototype",
      documentX: Math.max(0, px + scrollX),
      documentY: Math.max(0, py + scrollY),
    };
    if (
      target &&
      target !== document.body &&
      target !== document.documentElement
    ) {
      const rect = target.getBoundingClientRect();
      const selector = selectorFor(target);
      if (rect.width && rect.height && selector.length <= 500)
        Object.assign(anchor, {
          selector,
          offsetX: unit((px - rect.left) / rect.width),
          offsetY: unit((py - rect.top) / rect.height),
        });
    }
    return anchor;
  }
  function publish() {
    frame = 0;
    const positions = watched.map(({ id, anchor }) => {
      let x = (anchor.documentX ?? 0) - scrollX,
        y = (anchor.documentY ?? 0) - scrollY,
        visible = true;
      if (anchor.selector) {
        let element: Element | null = null;
        try {
          element = document.querySelector(anchor.selector);
        } catch {
          /* Invalid/stale selector stays hidden. */
        }
        if (!element) return { id, x: 0, y: 0, visible: false };
        const rect = element.getBoundingClientRect();
        x = rect.left + rect.width * (anchor.offsetX ?? 0.5);
        y = rect.top + rect.height * (anchor.offsetY ?? 0.5);
        visible =
          !!rect.width &&
          !!rect.height &&
          getComputedStyle(element).visibility !== "hidden" &&
          Number(getComputedStyle(element).opacity) > 0.01;
      }
      return {
        id,
        x: x / innerWidth,
        y: y / innerHeight,
        visible:
          visible && x >= 0 && x <= innerWidth && y >= 0 && y <= innerHeight,
      };
    });
    const serialized = JSON.stringify(positions);
    if (serialized === previous) return;
    previous = serialized;
    window.parent.postMessage(
      { type: "winston:comment:positions", version: 1, positions },
      origin,
    );
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(publish);
  };
  const receive = (event: MessageEvent) => {
    if (
      event.origin !== origin ||
      event.source !== parent ||
      event.data?.version !== 1
    )
      return;
    if (
      event.data.type === "winston:comment:capture" &&
      Number.isSafeInteger(event.data.requestId) &&
      Number.isFinite(event.data.x) &&
      Number.isFinite(event.data.y)
    ) {
      parent.postMessage(
        {
          type: "winston:comment:captured",
          version: 1,
          requestId: event.data.requestId,
          anchor: capture(event.data.x, event.data.y),
        },
        origin,
      );
    }
    if (
      event.data.type === "winston:comment:watch" &&
      Array.isArray(event.data.anchors)
    ) {
      watched = event.data.anchors
        .slice(0, 200)
        .filter(
          (item: Watched) =>
            typeof item?.id === "string" && item.anchor?.space === "prototype",
        );
      previous = "";
      schedule();
    }
  };
  window.addEventListener("message", receive);
  window.addEventListener("scroll", schedule, true);
  window.addEventListener("resize", schedule);
  const mutations = new MutationObserver(schedule);
  mutations.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      "class",
      "style",
      "hidden",
      "data-sandbox-font",
      "data-sandbox-button",
      "data-sandbox-layout",
    ],
  });
  const resize = new ResizeObserver(schedule);
  resize.observe(document.documentElement);
  return () => {
    cancelAnimationFrame(frame);
    mutations.disconnect();
    resize.disconnect();
    window.removeEventListener("message", receive);
    window.removeEventListener("scroll", schedule, true);
    window.removeEventListener("resize", schedule);
  };
}
