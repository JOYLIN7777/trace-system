package com.trace.system.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

/**
 * 智能体模型配置 mapper：SQL 全部收敛在 mapper-xml 中。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Mapper
public interface AgentModelConfigMapper {

    /** 全部模型配置（含禁用），默认模型排前 */
    List<Map<String, Object>> listAll();

    /** 按主键查询 */
    Map<String, Object> selectById(@Param("id") Long id);

    /** 启用的模型列表（默认模型排前） */
    List<Map<String, Object>> listEnabled();

    /** 用于 Embedding 复用的回退配置：启用、非 deepseek、已配置 Key 的默认模型 */
    Map<String, Object> selectFallbackEmbedding();

    /** 新增模型配置（回填自增主键到 row.id） */
    int insert(Map<String, Object> row);

    /** 更新模型配置（apiKey 为空字符串时保留原 Key 由 Service 控制传入原密文） */
    int update(Map<String, Object> row);

    /** 清除全部默认标记 */
    int clearDefault();

    /** 设为默认 */
    int setDefault(@Param("id") Long id);

    /** 删除模型配置 */
    int deleteById(@Param("id") Long id);
}
