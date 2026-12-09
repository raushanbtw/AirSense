import { useEffect, useState } from "react";
import { getUnreadCount } from "../../services/alertApi";

export default function useUnreadCount(userId) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!userId) return;
    let stop = false;
    const load = () =>
      getUnreadCount(userId).then((d) => { if (!stop) setCount(d.unread); }).catch(() => {});
    load();
    const t = setInterval(load, 30000);
    return () => { stop = true; clearInterval(t); };
  }, [userId]);
  return count;
}
