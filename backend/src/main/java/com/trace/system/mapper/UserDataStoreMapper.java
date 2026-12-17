package com.trace.system.mapper;

import com.trace.system.dto.sync.UserDataItem;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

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

    int upsert(@Param("key") String key, @Param("payload") String payload, @Param("updatedAt") long updatedAt);

    int upsertBatch(@Param("items") List<UserDataItem> items);

    int deleteByKey(@Param("key") String key);
}
