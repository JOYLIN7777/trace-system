package com.trace.system.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.trace.system.entity.InterfaceArchive;
import org.apache.ibatis.annotations.Mapper;

/**
 * 接口档案数据访问接口。
 * <p>
 * 继承MyBatis-Plus的BaseMapper以获得基础增删改查与分页能力。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Mapper
public interface InterfaceArchiveMapper extends BaseMapper<InterfaceArchive> {
}
