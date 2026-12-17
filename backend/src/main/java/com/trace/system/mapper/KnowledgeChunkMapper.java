package com.trace.system.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

/**
 * 向量知识库分块表 mapper（含 pgvector 向量运算），SQL 全部收敛在 mapper-xml 中。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Mapper
public interface KnowledgeChunkMapper {

    /** 读取项目下已有分块的键、哈希与向量文本，用于增量复用 */
    List<Map<String, Object>> selectByProject(@Param("projectCode") String projectCode);

    /** 批量 upsert：embeddingText 为 null 时保留库中已有向量 */
    int upsertChunks(@Param("items") List<Map<String, Object>> items);

    /** 按主键批量删除过期分块 */
    int deleteByIds(@Param("ids") List<Long> ids);

    /** 余弦相似度检索 */
    List<Map<String, Object>> search(@Param("vec") String vec,
                                     @Param("projectCode") String projectCode,
                                     @Param("sourceTypes") List<String> sourceTypes,
                                     @Param("topK") int topK);

    /** 按项目统计分块数与最近更新时间 */
    List<Map<String, Object>> stats(@Param("projectCode") String projectCode);

    /** 删除项目全部分块 */
    int deleteByProject(@Param("projectCode") String projectCode);
}
