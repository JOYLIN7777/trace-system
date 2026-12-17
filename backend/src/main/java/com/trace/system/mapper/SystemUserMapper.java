package com.trace.system.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

/**
 * 系统用户表 mapper：鉴权与用户管理的全部 SQL 收敛在 mapper-xml 中。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Mapper
public interface SystemUserMapper {

    int countAll();

    int countEnabledAdmins();

    Map<String, Object> selectByUsername(@Param("username") String username);

    Map<String, Object> selectById(@Param("id") Long id);

    List<Map<String, Object>> selectAll();

    int insert(@Param("username") String username,
               @Param("passwordHash") String passwordHash,
               @Param("displayName") String displayName,
               @Param("role") String role,
               @Param("status") String status);

    int updatePassword(@Param("id") Long id, @Param("passwordHash") String passwordHash);

    int updateProfile(@Param("id") Long id,
                      @Param("displayName") String displayName,
                      @Param("role") String role,
                      @Param("status") String status);

    int deleteById(@Param("id") Long id);
}
