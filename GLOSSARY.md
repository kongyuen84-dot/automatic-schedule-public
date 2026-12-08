# Automatic Schedule / 自動活動日程

An announcement-to-calendar workflow for the user's selected event sources.
將用戶指定來源嘅活動公告整理成日曆項目嘅流程。

## Language / 用語

**Source Post / 來源貼文**:
A post from a tracked source that may provide information about an **Event**.
追蹤來源嘅貼文，可能提供一項 **Event** 嘅資料。
_Avoid_: treating each post as a separate event / 將每則貼文直接當成獨立活動

**Event / 活動**:
One actual activity, potentially described by several **Source Posts**, represented by a single calendar item consolidating its related **Schedule Segments**.
一場實際活動，可以由多則 **Source Posts** 描述，並用一個日曆項目歸納相關 **Schedule Segments**。
_Avoid_: one calendar item per time slot / 每個時段獨立一個日曆項目

**Schedule Segment / 活動時段**:
A timed part of an **Event**, such as its performance or meet-and-greet session.
一個 **Event** 入面有指定時間嘅部分，例如表演或見面會。

**Source Evidence / 來源證據**:
The specific source material supporting a field of an **Event**, such as quoted post text or an image region.
支持某個 **Event** 欄位嘅具體來源內容，例如貼文引文或圖片範圍。

**Review Item / 待檢閱項目**:
An announcement or candidate **Event** with missing or conflicting information that requires resolution before synchronization.
資料有缺漏或衝突、需要釐清後先同步嘅公告或候選 **Event**。

**Setlist / 演出歌單**:
The ordered songs performed at one **Event**, including an overture and encore when supported by **Source Evidence**. A Setlist supplements an existing Event; it is not a new Event.
一場 **Event** 演出嘅歌曲次序，按 **Source Evidence** 保留序曲同安可；歌單係原有活動嘅補充資料。
_Avoid_: treating a post's publication date as its performance date / 將貼文發佈日期當成演出日期
