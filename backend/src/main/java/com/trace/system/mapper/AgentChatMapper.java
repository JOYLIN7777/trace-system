package com.trace.system.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

/**
 * 智能体会话/消息/用量 mapper：SQL 全部收敛在 mapper-xml 中。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Mapper
public interface AgentChatMapper {

    /** 当前用户在某项目下的会话列表（最近更新在前） */
    List<Map<String, Object>> listSessions(@Param("userId") Long userId, @Param("projectCode") String projectCode);

    /** 按主键查询会话 */
    Map<String, Object> selectSession(@Param("id") Long id);

    /** 新建会话（回填自增主键到 row.id） */
    int insertSession(Map<String, Object> row);

    /** 重命名会话 */
    int updateSessionTitle(@Param("id") Long id, @Param("userId") Long userId, @Param("title") String title);

    /** 刷新会话更新时间 */
    int touchSession(@Param("id") Long id);

    /** 删除会话（校验归属） */
    int deleteSession(@Param("id") Long id, @Param("userId") Long userId);

    /** 删除当前用户在某项目下的全部会话 */
    int deleteSessionsByProject(@Param("userId") Long userId, @Param("projectCode") String projectCode);

    /** 会话消息列表（按时间正序） */
    List<Map<String, Object>> listMessages(@Param("sessionId") Long sessionId);

    /** 新增消息（回填自增主键到 row.id） */
    int insertMessage(Map<String, Object> row);

    /** 删除会话下全部消息 */
    int deleteMessagesBySession(@Param("sessionId") Long sessionId);

    /** 删除当前用户在某项目下的全部消息 */
    int deleteMessagesByProject(@Param("userId") Long userId, @Param("projectCode") String projectCode);

    /** 记录一次模型调用用量 */
    int insertUsage(Map<String, Object> row);
}
