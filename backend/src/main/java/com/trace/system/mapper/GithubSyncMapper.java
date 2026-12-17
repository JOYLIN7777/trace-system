package com.trace.system.mapper;

import com.trace.system.entity.GithubSyncConfig;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

/**
 * GitHub 同步配置与日志的 SQL 全部收敛在 mapper-xml 中。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Mapper
public interface GithubSyncMapper {

    List<GithubSyncConfig> listAll();

    List<GithubSyncConfig> listEnabled();

    GithubSyncConfig selectByProject(@Param("projectCode") String projectCode);

    int upsert(GithubSyncConfig config);

    int updateSyncResult(@Param("projectCode") String projectCode,
                         @Param("status") String status,
                         @Param("message") String message,
                         @Param("newCommits") int newCommits,
                         @Param("lastCommitSha") String lastCommitSha,
                         @Param("lastSyncAt") long lastSyncAt);

    int deleteByProject(@Param("projectCode") String projectCode);

    int insertLog(@Param("projectCode") String projectCode,
                  @Param("status") String status,
                  @Param("message") String message,
                  @Param("newCommits") int newCommits,
                  @Param("triggerType") String triggerType,
                  @Param("createTime") long createTime);

    List<Map<String, Object>> listLogs(@Param("projectCode") String projectCode,
                                       @Param("limit") int limit);
}
