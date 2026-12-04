export const times = ["2026-11-02T05:00:00.000Z", "2026-11-03T05:00:00.000Z"];
export function sample(i) {
  const ts = times[i];
  const account = "验收品牌";
  const post = (id, k, v) => ({
    id,
    account,
    platform: "IG",
    url: "https://www.instagram.com/p/" + id + "/",
    published_at: "2026-11-01T12:00:00Z",
    keywords: k,
    text: "隔离验收内容 " + id,
    views: v,
    likes: 3,
    comments: 1,
    shares: null,
  });
  const ad = (id, status = "active") => ({
    id,
    page_id: "101",
    account,
    url: "https://www.facebook.com/ads/library/?id=" + id,
    status,
    text: "验收素材 " + id,
  });
  return {
    version: 1,
    source: "隔离验收",
    region: "韩国",
    observed_at: ts,
    posts: [
      post("a", ["收纳", "梳具"], 100 + 48 * i),
      ...(i ? [post("b", ["梳具"], 80)] : []),
    ],
    topics: [
      {
        keyword: "梳具",
        count: i ? 0 : 5,
        url: "https://www.instagram.com/explore/tags/brush/",
        platform: "IG",
      },
    ],
    ads: i
      ? [ad("1"), ad("3"), ad("4", "stopped")]
      : [ad("1"), ad("2"), ad("4")],
    ad_checks: [
      {
        page_id: "101",
        account,
        count: i ? 2 : 3,
        url: "https://www.facebook.com/ads/library/?view_all_page_id=101",
      },
      {
        page_id: "102",
        account: "已核查零投放",
        count: 0,
        url: "https://www.facebook.com/ads/library/?view_all_page_id=102",
      },
    ],
  };
}
export const kolCsv =
  "账户名,平台,发布链接,合作价格,播放量,点赞数,收藏数,转发数,合作状态,币种,观察窗口,备注\r\n甲,IG,https://example.com/a,100,1000,50,20,10,已结案,KRW,发布后 7 天,\r\n乙,IG,https://example.com/b,50,500,20,10,0,已完成,KRW,发布后 7 天,\r\n丙,IG,,80,,1,1,1,进行中,KRW,,待发\r\n丁,IG,,80,50,1,,1,已结案,KRW,,缺收藏\r\n戊,IG,,100,50,2,1,0,已结案,USD,,币种不同";
