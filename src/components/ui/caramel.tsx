import { useEffect, useRef } from "react";
import type { CaramelPuddingApi } from "../../lib/client/caramel/caramel-pudding.esm.js";
import { caramelHint } from "./caramel-rules.ts";

export function CaramelMount() {
  const api = useRef<CaramelPuddingApi | null>(null);

  useEffect(() => {
    let gone = false;
    void import("../../lib/client/caramel/caramel-pudding.esm.js").then((loaded) => {
      const cp = loaded.default;
      if (gone || !cp) return;
      cp.config.menus = false;
      cp.config.hint = (_el, tier, rect, vw) => caramelHint(tier, rect.width, rect.height, vw);
      cp.config.pudding = true;
      cp.config.caramel = true;
      cp.bind(document);
      api.current = cp;
      (window as unknown as { CaramelPudding?: CaramelPuddingApi }).CaramelPudding = cp;
    });
    return () => {
      gone = true;
      api.current?.unbind(document);
      api.current = null;
    };
  }, []);

  return null;
}
