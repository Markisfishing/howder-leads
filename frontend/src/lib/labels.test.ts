import { ACTIVITY_LABELS, activityNote, CAMPAIGN_STATUS_LABELS, dataSourceLabel, displayTemplateName } from "./labels";

describe("紀錄動作與資料來源中文化", () => {
  it("test_ux_activity_labels_cover_send_and_case：寄信與案件動作不再顯示英文代碼", () => {
    expect(ACTIVITY_LABELS.send).toBe("寄出邀請信");
    expect(ACTIVITY_LABELS.case_open).toBe("開立案件");
    expect(ACTIVITY_LABELS.case_update).toBe("回填案件");
  });

  it("test_ux_data_source_label：認得的來源翻中文，不認得的照原文", () => {
    expect(dataSourceLabel("expo")).toBe("展覽名錄");
    expect(dataSourceLabel(" B2B ")).toBe("B2B 平台");
    expect(dataSourceLabel("某某網站")).toBe("某某網站");
  });
});

describe("往來紀錄備註", () => {
  it("test_m2_01b_contact_activity_note_in_chinese：聯絡人紀錄的代碼翻成中文", () => {
    expect(activityNote("contact_add", "business_card")).toBe("來源：名片");
    expect(activityNote("contact_update", "email,title")).toBe("改了email、職稱");
    expect(activityNote("note", "已電話聯絡")).toBe("已電話聯絡");
    expect(activityNote("contact_add", null)).toBeNull();
  });
});

describe("批次狀態", () => {
  it("test_m2_16_ready_label：草稿都審完、還沒按寄出顯示「待寄出」", () => {
    expect(CAMPAIGN_STATUS_LABELS.ready).toBe("待寄出");
    expect(CAMPAIGN_STATUS_LABELS.reviewing).toBe("待審核");
  });
});

describe("模板名稱", () => {
  it("test_template_name_hides_internal_placeholder_note：正式 UI 不顯示開發註記", () => {
    expect(displayTemplateName("初版邀請信（佔位文字，待 SPEC 11-5 確認）")).toBe("初版邀請信");
  });
});
