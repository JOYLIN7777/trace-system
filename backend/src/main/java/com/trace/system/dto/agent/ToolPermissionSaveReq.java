package com.trace.system.dto.agent;

import lombok.Data;

import java.util.List;

/**
 * 工具权限矩阵保存请求（管理员在「权限管理」页签编辑后提交）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class ToolPermissionSaveReq {

    /** 权限项列表（每个工具一行，未传的字段保持原值） */
    private List<Item> items;

    /** 单个工具的权限设置 */
    @Data
    public static class Item {

        /** 工具名（必须存在于后端工具目录） */
        private String name;

        /** 普通用户是否允许使用 */
        private Boolean user;

        /** 管理员是否允许使用 */
        private Boolean admin;
    }
}
