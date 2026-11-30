// 推薦完整清單的行高：舒適（預設）或緊湊，記在自己的瀏覽器
export type Density = "comfortable" | "compact";

const KEY = "howder.density";

export function loadDensity(): Density {
  try {
    return localStorage.getItem(KEY) === "compact" ? "compact" : "comfortable";
  } catch {
    return "comfortable";
  }
}

export function saveDensity(density: Density): void {
  try {
    localStorage.setItem(KEY, density);
  } catch {
    // 無痕模式等存不了，只影響重新整理後要再選一次
  }
}
