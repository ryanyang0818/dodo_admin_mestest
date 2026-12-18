USE [MWF_GTIMES5];
GO
ALTER VIEW [dbo].[VW_WORPT_STOP_REC]
AS
SELECT
        /* 報工資料 */
        e.SID                                                                           ,
        e.ACTION_LINK_SID                                                               ,
        e.WO                                                                            ,
        e.LOT                                                                           ,
        lot_info.STATUS                                            AS LOT_STATUS        ,
        e.PART_NO                                                                       ,
        p.PART_NAME                                                                     ,
        e.LINE_NO                                                                       ,
        wm.ERP_LINE_NO AS WO_ERP_LINE_NO,  -- 工單生產線代號
        wm.ERP_LINE    AS WO_ERP_LINE,     -- 工單生產線名稱
        e.ROUTE_NO                                                                      ,
        e.OUTPUT_QTY                                                                    ,
        e.SCRAP_QTY                                                                     ,
        e.REPORT_USER_NUM                                                               ,
        e.WORK_TOTAL                                                                    ,
        CAST(ROUND(e.WORK_TOTAL / 60.0, 2) AS decimal(18, 2))      AS WORK_HR_TOTAL     ,
        e.EQUIPMENT_TOTAL                                                               ,
        CAST(ROUND(e.EQUIPMENT_TOTAL / 60.0, 2) AS decimal(18, 2)) AS EQUIPMENT_HR_TOTAL,
        e.REPORT_DATE                                                                   ,
        CONVERT(char(6), e.REPORT_DATE, 112)                       AS REPORT_DATE_YM    ,
        e.START_TIME                                                                    ,
        e.END_TIME                                                                      ,
        e.STATUS                                                                        ,
        CASE
                e.STATUS
        WHEN
                'I'
        THEN
                N'維護中'
        WHEN
                'N'
        THEN
                N'待上傳'
        WHEN
                'Y'
        THEN
                N'已上傳'
        ELSE
                e.STATUS
        END                                                        AS REPORT_STATUS_NAME,
        e.ERP_STATUS                                                                    ,
        e.ERP_MESSAGE                                                                   ,
        e.MES_NO                                                                        ,
        e.NOTE                                                                          ,
        /* 過站說明：同一次過站事件的最新一筆 */
        remark_info.REMARK                                         AS STATION_REMARK    ,
        /* 停機資料 */
        s.LOT                                                      AS STOP_LOT          ,
        s.START_TIME                                               AS STOP_START_TIME   ,
        s.END_TIME                                                 AS STOP_END_TIME     ,
        CASE
        WHEN
                s.START_TIME IS NOT NULL
                AND s.END_TIME IS NOT NULL
        THEN
                DATEDIFF(SECOND, s.START_TIME, s.END_TIME) / 60.0
        END                                                        AS STOP_MINUTES      ,
        /* 停機原因 */
        rc.CATEGORY_NAME                                                                ,
        r.REASON_NO                                                                     ,
        r.REASON                                                                        ,
        r.DESCRIPTION                                                                   ,
        /* 停機設備 */
        s.EQP_SID                                                                       ,
        eq.EQP_NO                                                                       ,
        eq.EQP_NAME                                                                     ,
        eq.LOCATION                                                                     ,
        /* 停機紀錄建立／更新資訊 */
        s.CREATE_USER                                                                   ,
        cu.USER_NAME                                               AS CREATE_USER_NAME  ,
        s.CREATE_DATE                                                                   ,
        CASE
        WHEN
                s.CREATE_DATE IS NOT NULL
        THEN
                'Y'
        ELSE
                'N'
        END                                                        AS isStop            ,
        s.UPDATE_USER                                                                   ,
        uu.USER_NAME                                               AS UPDATE_USER_NAME  ,
        s.UPDATE_DATE
FROM
        MWF_GTIMES5.dbo.ZZ_OPER_WORKT_ERP_SUMMARY AS e
        /* 工單生產線資料 */
LEFT JOIN
        MWF_METADATA.dbo.WO_MASTER AS wm
ON
        wm.WO = e.WO
        AND wm.FACTORY = 'MWF'
        /* 報工彙總與停機紀錄 */
LEFT JOIN
        MWF_GTIMES5.dbo.ZZ_EQP_STOP_RECORD AS s
ON
        s.ACTION_LINK_SID = e.ACTION_LINK_SID
        /* 新增：取得同一次過站事件的最新說明 */
OUTER APPLY
        (
                SELECT
                        TOP (1) rem.REMARK
                FROM
                        MWF_GTIMES5.dbo.WP_LOT_REMARK AS rem
                WHERE
                        rem.ACTION_LINK_SID = e.ACTION_LINK_SID
                ORDER BY
                        rem.CREATE_DATE DESC) AS remark_info
        /* 取得批號目前狀態 */
OUTER APPLY
        (
                SELECT
                        TOP (1) l.STATUS
                FROM
                        MWF_GTIMES5.dbo.WP_LOT AS l
                WHERE
                        l.LOT = e.LOT
                ORDER BY
                        l.UPDATE_DATE DESC) AS lot_info
LEFT JOIN
        MWF_GTIMES5.dbo.PF_PARTNO AS p
ON
        p.PARTNO = e.PART_NO
LEFT JOIN
        MWF_GTIMES5.dbo.PF_REASONCODE AS r
ON
        r.REASON_SID = s.REASON_SID
LEFT JOIN
        MWF_GTIMES5.dbo.PF_REASON_CATEGORY AS rc
ON
        rc.REASON_CATEGORY_SID = s.REASON_CATEGORY_SID
LEFT JOIN
        MWF_GTIMES5.dbo.FC_EQUIPMENT AS eq
ON
        eq.EQP_SID = s.EQP_SID
LEFT JOIN
        MWF_GTIMES5.dbo.AD_USER AS cu
ON
        cu.ACCOUNT_NO = s.CREATE_USER
LEFT JOIN
        MWF_GTIMES5.dbo.AD_USER AS uu
ON
        uu.ACCOUNT_NO = s.UPDATE_USER;
GO
