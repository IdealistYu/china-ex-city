---
name: china-city-footprint
description: Help a user turn the list of Chinese cities they have been to into a backup file for 城市制霸 / CN City Level (china.loveyou.moe), a free footprint map of China's 370 cities, so they can import it instead of clicking each city.
---

# China city footprint map (城市制霸 / CN City Level)

https://china.loveyou.moe/ is a free, no-sign-up web page where people color the 370 prefecture-level cities of China (plus Hong Kong, Macao and Taiwan) by how well they know them, then export a map image or share a link. Versions: Chinese `/`, English `/en/`, Japanese `/ja/`, Korean `/ko/`. Everything is stored only in the user's own browser; the site has no API and no accounts.

## What you can do for the user

Write a JSON backup from what the user tells you, give it to them as a `.json` file, and tell them to open the site and click **Import** (导入 / インポート / 가져오기) in the side panel. The site shows what it will import and lets them merge or replace.

## Backup format

```json
{
  "cities": [
    { "name": "杭州市", "level": 5 },
    { "name": "成都市", "level": 3 },
    { "name": "香港特别行政区", "level": 1 }
  ]
}
```

- `level`: 5 lived there (a year or more), 4 stayed (a month or more), 3 traveled / visited, 2 got off there but didn't really visit (e.g. a business trip), 1 passed through (transit). Omit cities the user hasn't been to.
- `name`: use the **Chinese name** of the prefecture-level city (地级市, 自治州, 地区, 盟), e.g. `广州市`, `延边朝鲜族自治州`, `北京市`. Short names like `广州` also work. Chinese names are unique and accepted by every language version; English names are accepted only by the English version and some (Suzhou, Taizhou, Fuzhou, Yichun, Yulin) are ambiguous and will be skipped.
- Optionally add `"code"`: the 6-digit administrative division code (e.g. `"440100"` for 广州市); it takes precedence over `name`.
- Counties and districts are not separate entries: map them to their prefecture-level city (e.g. 婺源 → 上饶市, 九寨沟 → 阿坝藏族羌族自治州). Hong Kong, Macao and Taiwan are one entry each.
- A simple object also works: `{ "广州市": 3, "杭州市": 5 }`.

## Good to know

- Ask the user which level fits when it isn't clear; the score is the sum of the levels (370 cities × 5 = 1,850 at most).
- After importing, the user can export a country or province map image, or share a read-only link, from the site itself.
- Usage guide: https://china.loveyou.moe/about.html (English: https://china.loveyou.moe/en/about.html).
