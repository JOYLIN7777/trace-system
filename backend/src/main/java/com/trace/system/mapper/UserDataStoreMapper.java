package com.trace.system.mapper;

import com.trace.system.dto.sync.UserDataItem;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

/**
 * 前端本地数据同步表 mapper：所有 user_data_store SQL 收敛在 mapper-xml 中。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Mapper
public interface UserDataStoreMapper {

    List<UserDataItem> selectAll();

    UserDataItem selectByKey(@Param("key") String key);

    /** 仅返回 key + 更新时间，供前端低频轮询判断是否需要拉取完整 payload */
    List<Map<String, Object>> selectMeta();

    int upsert(@Param("key") String key, @Param("payload") String payload, @Param("updatedAt") long updatedAt);

    int upsertBatch(@Param("items") List<UserDataItem> items);

    int deleteByKey(@Param("key") String key);
}
