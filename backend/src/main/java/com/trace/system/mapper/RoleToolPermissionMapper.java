package com.trace.system.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

/**
 * 工具权限矩阵 mapper：角色 × 工具是否允许调用，SQL 全部收敛在 mapper-xml 中。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Mapper
public interface RoleToolPermissionMapper {

    /** 全部权限行（role / toolName / allowed / updateTime） */
    List<Map<String, Object>> listAll();

    /** 批量写入权限（按 role + tool_name 冲突则更新 allowed） */
    int upsertBatch(@Param("items") List<Map<String, Object>> items);
}
